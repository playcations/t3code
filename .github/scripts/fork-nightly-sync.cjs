const { execFileSync, spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { resolveLatestNightlyCommit } = require("./check-nightly-release.cjs");
const { mergeCatalog, formatMergedCatalog } = require("./fork-catalog-merge.cjs");

const STATE_PATH = ".github/fork-nightly.json";
const UPSTREAM = { owner: "pingdotgg", repo: "t3code" };
const FORK = "playcations/t3code";
// Translation catalogs pass through git output and exceed Node's 1 MiB default.
const MAX_BUFFER = 256 * 1024 * 1024;

function assertSha(value) {
  if (!/^[a-f0-9]{40}$/.test(value)) throw new Error("Invalid source commit");
  return value;
}

function git(cwd, args, options = {}) {
  return execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    ...options,
  });
}

function readState(cwd, ref) {
  const state = JSON.parse(git(cwd, ["show", `${assertSha(ref)}:${STATE_PATH}`]));
  if (state.schemaVersion !== 1 || state.nightly.repository !== "pingdotgg/t3code")
    throw new Error("The fork has no valid pinned nightly base");
  assertSha(state.nightly.commit);
  return state;
}

function sameNightly(a, b) {
  return a.tag === b.tag && a.commit === b.commit;
}

// Long markers so a line in the file itself can't pass for one.
const MARKER_SIZE = 23;
const MARKERS = {
  open: `${"<".repeat(MARKER_SIZE)} upstream`,
  base: `${"|".repeat(MARKER_SIZE)} base`,
  split: "=".repeat(MARKER_SIZE),
  close: `${">".repeat(MARKER_SIZE)} fork`,
};

/** Where the original lines sit unchanged in the fork's lines, or -1 if the fork changed them. */
function insertionPoint(original, fork) {
  // Both sides added lines at one spot: the fork's stay next to the line they followed.
  if (original.length === 0) return fork.length;
  const matches = [];
  for (let at = 0; at + original.length <= fork.length; at++)
    if (original.every((line, offset) => fork[at + offset] === line)) matches.push(at);
  return matches.length === 1 ? matches[0] : -1;
}

/**
 * Settles diff3 conflicts in which the fork only added lines before or after the original ones:
 * upstream's version takes the original's place and the fork's lines stay on their side of it.
 * Returns null if any conflict needs a person.
 */
function settleForkInsertions(merged) {
  const lines = merged.split("\n");
  const settled = [];
  let index = 0;
  let conflicts = 0;
  const until = (marker) => {
    const start = index;
    while (index < lines.length && lines[index] !== marker) index++;
    if (index === lines.length) return null;
    return lines.slice(start, index++);
  };
  while (index < lines.length) {
    if (lines[index] !== MARKERS.open) {
      settled.push(lines[index++]);
      continue;
    }
    index++;
    const upstream = until(MARKERS.base);
    const original = upstream && until(MARKERS.split);
    const fork = original && until(MARKERS.close);
    if (!fork) return null;
    const at = insertionPoint(original, fork);
    if (at === -1) return null;
    settled.push(...fork.slice(0, at), ...upstream, ...fork.slice(at + original.length));
    conflicts++;
  }
  return { text: settled.join("\n"), conflicts };
}

function unmergedFiles(cwd) {
  return git(cwd, ["diff", "--name-only", "--diff-filter=U"]).trim().split("\n").filter(Boolean);
}

/** Settles the files `git apply --3way` left conflicted where it can; returns the settled files. */
function settleConflictedFiles(cwd) {
  return unmergedFiles(cwd).filter((file) => {
    const stages = {};
    for (const entry of git(cwd, ["ls-files", "--unmerged", "-z", "--", file]).split("\0")) {
      const [, blob, stage] = entry.split("\t")[0].split(" ");
      if (stage) stages[stage] = blob;
    }
    if (!stages[1] || !stages[2] || !stages[3]) return false;
    // `merge-file --object-id` aborts in linked worktrees, so merge copies of the three versions.
    const dir = mkdtempSync(path.join(tmpdir(), "fork-conflict-"));
    let merged;
    try {
      const versions = [stages[2], stages[1], stages[3]].map((blob, index) => {
        const copy = path.join(dir, String(index));
        writeFileSync(copy, git(cwd, ["cat-file", "blob", blob], { encoding: null }));
        return copy;
      });
      merged = spawnSync(
        "git",
        [
          "merge-file",
          "--stdout",
          "--diff3",
          `--marker-size=${MARKER_SIZE}`,
          "-L",
          "upstream",
          "-L",
          "base",
          "-L",
          "fork",
          ...versions,
        ],
        { cwd, encoding: "utf8", maxBuffer: MAX_BUFFER },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    if (merged.error || merged.status === null || merged.status > 127) return false;
    const result = settleForkInsertions(merged.stdout);
    if (!result || result.conflicts !== merged.status) return false;
    writeFileSync(path.join(cwd, file), result.text);
    git(cwd, ["add", "--", file]);
    return true;
  });
}

/** Commits the index as the fork on `nightly`, with the fork's own .github and the new pin. */
function commitCandidate({ cwd, base, nightly, settled = [] }) {
  // Workflow files require a broader token to rewrite; this fork owns its CI configuration.
  git(cwd, ["restore", `--source=${base}`, "--staged", "--worktree", "--", ".github"]);
  writeFileSync(
    path.join(cwd, STATE_PATH),
    JSON.stringify({ schemaVersion: 1, nightly, pendingValidation: false }, null, 2) + "\n",
  );
  git(cwd, ["add", STATE_PATH]);
  const tree = git(cwd, ["write-tree"]).trim();
  const sha = git(
    cwd,
    [
      "commit-tree",
      tree,
      "-p",
      base,
      "-p",
      nightly.commit,
      "-m",
      `chore: sync upstream nightly ${nightly.tag}`,
      ...(settled.length > 0
        ? [
            "-m",
            `Kept the fork's added lines next to upstream's changes in:\n${settled.map((file) => `- ${file}`).join("\n")}`,
          ]
        : []),
    ],
    {
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "github-actions[bot]",
        GIT_AUTHOR_EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
        GIT_COMMITTER_NAME: "github-actions[bot]",
        GIT_COMMITTER_EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
      },
    },
  ).trim();
  return assertSha(sha);
}

function createNightlyCandidate({ cwd, base, nightly }) {
  assertSha(base);
  assertSha(nightly.commit);
  const state = readState(cwd, base);
  git(cwd, ["merge-base", "--is-ancestor", state.nightly.commit, base]);
  // Old fork history contains unreleased commits; diff from the pinned nightly, not merge-base.
  const patch = git(
    cwd,
    [
      "diff",
      "--binary",
      "--full-index",
      state.nightly.commit,
      base,
      "--",
      ".",
      ":(exclude).github",
    ],
    {
      encoding: null,
    },
  );
  const catalogPaths = git(cwd, [
    "diff",
    "--name-only",
    state.nightly.commit,
    base,
    "--",
    "apps/*/src/i18n/translations/*.json",
  ])
    .trim()
    .split("\n")
    .filter(Boolean);
  const catalogs = catalogPaths.map((file) => {
    const read = (ref) => {
      const entry = git(cwd, ["ls-tree", ref, "--", file]);
      return entry.length === 0 ? "{}\n" : git(cwd, ["show", `${ref}:${file}`]);
    };
    const fork = read(base);
    const upstream = read(nightly.commit);
    return {
      file,
      fork,
      upstream,
      ...mergeCatalog(
        JSON.parse(read(state.nightly.commit)),
        JSON.parse(fork),
        JSON.parse(upstream),
      ),
    };
  });
  git(cwd, ["checkout", "--quiet", "--detach", nightly.commit]);
  const applied =
    patch.length === 0
      ? { status: 0 }
      : spawnSync(
          "git",
          [
            "-c",
            "core.hooksPath=/dev/null",
            "apply",
            "--3way",
            "--binary",
            ...catalogPaths.map((file) => `--exclude=${file}`),
            "-",
          ],
          {
            cwd,
            input: patch,
            encoding: "utf8",
            maxBuffer: MAX_BUFFER,
          },
        );
  const catalogConflicts = catalogs
    .filter((entry) => entry.conflicts.length > 0)
    .map((entry) => entry.file);
  for (const { file, catalog, fork, upstream } of catalogs) {
    if (catalogConflicts.includes(file)) continue;
    writeFileSync(path.join(cwd, file), formatMergedCatalog(catalog, fork, upstream));
    git(cwd, ["add", "--", file]);
  }
  // A failed apply that left no conflicted files is an error (e.g. modify/delete), not a conflict to settle.
  const conflicted = applied.status !== 0 && unmergedFiles(cwd).length > 0;
  const settled = conflicted ? settleConflictedFiles(cwd) : [];
  const conflicts = unmergedFiles(cwd);
  const applyErrors =
    applied.status !== 0 && !conflicted
      ? [
          ...(applied.stderr || "").matchAll(
            /^error: (.+?): (?:does not exist in index|already exists in working directory)/gm,
          ),
        ].map((match) => match[1])
      : [];
  if (
    (applied.status !== 0 && !conflicted) ||
    conflicts.length > 0 ||
    catalogConflicts.length > 0
  ) {
    return {
      status: "conflict",
      conflicts: [...new Set([...conflicts, ...applyErrors, ...catalogConflicts])],
      detail: applied.stderr,
      base,
      nightly,
    };
  }
  return {
    status: "candidate",
    sha: commitCandidate({ cwd, base, nightly, settled }),
    conflicts: [],
    settled,
    base,
    nightly,
  };
}

/** The nightly a run builds on: the newest one upstream has published. */
async function selectNightly({ github, core }) {
  const selected = await resolveLatestNightlyCommit({ github, context: { repo: UPSTREAM }, core });
  return {
    repository: "pingdotgg/t3code",
    tag: selected.tag,
    commit: assertSha(selected.sha),
    url: `https://github.com/pingdotgg/t3code/releases/tag/${selected.tag}`,
  };
}

async function prepareNightly({ github, context, core, cwd = process.cwd() }) {
  if (`${context.repo.owner}/${context.repo.repo}` !== FORK)
    throw new Error("Nightly sync runs only in the personal fork");
  const base = assertSha(git(cwd, ["rev-parse", "HEAD"]).trim());
  const state = readState(cwd, base);
  const output = (result) => {
    const values = {
      ready: Boolean(result.sha),
      status: result.status,
      is_sync:
        result.status === "candidate" ||
        result.status === "conflict" ||
        context.eventName === "schedule",
      sha: result.sha ?? "",
      base,
      branch: result.branch ?? "",
      nightly_tag: result.nightly?.tag ?? state.nightly.tag,
      nightly_sha: result.nightly?.commit ?? state.nightly.commit,
      conflicts: JSON.stringify(result.conflicts ?? []),
    };
    for (const [key, value] of Object.entries(values)) core.setOutput(key, String(value));
    return result;
  };
  core.setOutput("base", base);
  core.setOutput("is_sync", "true");
  if (context.eventName === "push" && context.sha !== base) return output({ status: "superseded" });
  const nightly = await selectNightly({ github, core });
  core.setOutput("nightly_tag", nightly.tag);
  core.setOutput("nightly_sha", nightly.commit);
  if (sameNightly(state.nightly, nightly) && !state.pendingValidation)
    return output(
      context.eventName === "schedule"
        ? { status: "no-change", nightly }
        : { status: "direct", sha: base, nightly },
    );

  if (!/^(?:nightly-)?v\d+\.\d+\.\d+-nightly\.[0-9A-Za-z.-]+$/.test(nightly.tag))
    throw new Error("Unexpected upstream nightly tag");
  git(cwd, [
    "fetch",
    "--no-tags",
    "https://github.com/pingdotgg/t3code.git",
    `refs/tags/${nightly.tag}`,
  ]);
  if (git(cwd, ["rev-parse", "FETCH_HEAD^{commit}"]).trim() !== nightly.commit)
    throw new Error("The nightly tag changed during preparation; retry the sync");
  const result = createNightlyCandidate({ cwd, base, nightly });
  if (result.status === "conflict") {
    core.warning(result.detail || "The fork patch could not be applied");
    return output(result);
  }
  const attempt = process.env.GITHUB_RUN_ATTEMPT;
  if (!/^\d+$/.test(String(context.runId)) || !/^\d+$/.test(attempt))
    throw new Error("Missing workflow run identity");
  const branch = `automation/nightly-${context.runId}-${attempt}`;
  git(cwd, ["push", "origin", `${result.sha}:refs/heads/${branch}`]);
  return output({ ...result, branch });
}

module.exports = {
  assertSha,
  commitCandidate,
  createNightlyCandidate,
  git,
  prepareNightly,
  readState,
  sameNightly,
  selectNightly,
  settleForkInsertions,
};
