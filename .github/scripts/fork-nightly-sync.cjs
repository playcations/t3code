const { execFileSync, spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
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
  git(cwd, ["checkout", "--detach", nightly.commit]);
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
  if (applied.status !== 0 || catalogConflicts.length > 0) {
    const conflicts = git(cwd, ["diff", "--name-only", "--diff-filter=U"])
      .trim()
      .split("\n")
      .filter(Boolean);
    return {
      status: "conflict",
      conflicts: [...conflicts, ...catalogConflicts],
      detail: applied.stderr,
      base,
      nightly,
    };
  }
  for (const { file, catalog, fork, upstream } of catalogs) {
    writeFileSync(path.join(cwd, file), formatMergedCatalog(catalog, fork, upstream));
    git(cwd, ["add", "--", file]);
  }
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
  return { status: "candidate", sha: assertSha(sha), conflicts: [], base, nightly };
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
  const selected = await resolveLatestNightlyCommit({ github, context: { repo: UPSTREAM }, core });
  const nightly = {
    repository: "pingdotgg/t3code",
    tag: selected.tag,
    commit: assertSha(selected.sha),
    url: `https://github.com/pingdotgg/t3code/releases/tag/${selected.tag}`,
  };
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

module.exports = { createNightlyCandidate, prepareNightly, sameNightly };
