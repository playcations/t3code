#!/usr/bin/env node
// Runs the workflow's checks on this checkout's changes applied to the newest published nightly, in a
// worktree beside it. --resolved commits a conflict resolved there first. Usage: FORK_ANDROID.md.
// Exit codes: 0 passed, 1 a check failed, 2 the changes conflict with the nightly.
const { execFileSync, spawnSync } = require("node:child_process");
const {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const {
  commitCandidate,
  createNightlyCandidate,
  git,
  readState,
  sameNightly,
  selectNightly,
} = require("./fork-nightly-sync.cjs");

const SENDER = ".github/fork-push-sender";

const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
const worktree = `${root}-nightly-check`;
const logs = path.join(tmpdir(), `fork-verify-${process.pid}`);
const say = (message) => console.log(`[fork-verify] ${message}`);

/** The two GitHub calls nightly selection makes, through the signed-in gh. */
const gh = (args) => JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8" }));
const github = {
  graphql: async (query, variables) =>
    gh([
      "graphql",
      "-f",
      `query=${query}`,
      ...Object.entries(variables).flatMap(([key, value]) =>
        value === null ? [] : ["-f", `${key}=${value}`],
      ),
    ]).data,
  rest: {
    repos: {
      getCommit: async ({ owner, repo, ref }) => ({
        data: gh([`repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`]),
      }),
    },
  },
};

/** HEAD, or a commit nothing points to that also holds the uncommitted and untracked changes. */
function snapshot() {
  const head = git(root, ["rev-parse", "HEAD"]).trim();
  if (git(root, ["status", "--porcelain"]).trim() === "") return head;
  const env = { ...process.env, GIT_INDEX_FILE: path.join(logs, "index") };
  git(root, ["read-tree", "HEAD"], { env });
  git(root, ["add", "-A"], { env });
  const tree = git(root, ["write-tree"], { env }).trim();
  return git(root, ["commit-tree", tree, "-p", head, "-m", "fork-verify snapshot"]).trim();
}

/** check:changed's failed steps without the passing ones, or the end of any other log. */
function failures(log) {
  const failed = log.split(/^(?=> vp )/m).filter((step) => /^> vp .*\bFAIL\b/.test(step));
  const parts = failed.length > 0 ? failed : [log.split("\n").slice(-60).join("\n")];
  return parts.map((part) => part.slice(0, 8000)).join("\n");
}

function run(name, command, args) {
  const log = path.join(logs, `${name.replaceAll(" ", "-")}.log`);
  const started = Date.now();
  const out = openSync(log, "w");
  const { status } = spawnSync(command, args, { cwd: worktree, stdio: ["ignore", out, out] });
  closeSync(out);
  const passed = status === 0;
  const seconds = Math.round((Date.now() - started) / 1000);
  say(`${passed ? "pass" : "FAIL"}  ${name}  ${seconds}s  ${log}`);
  if (!passed) console.log(failures(readFileSync(log, "utf8")));
  return passed;
}

/** The workflow's checks. The sender can't fail a nightly, so it is reported apart. */
function verify(nightly) {
  if (!run("install", "vp", ["i", "--frozen-lockfile"])) return false;
  const sender = run("push sender", "vp", [
    "exec",
    "effect-tsgo",
    "vp",
    "check",
    `${SENDER}/sender.ts`,
  ]);
  rmSync(path.join(worktree, SENDER), { recursive: true, force: true });
  const changed = git(worktree, [
    "diff",
    "-z",
    "--name-only",
    "--diff-filter=d",
    nightly.commit,
    "--",
    "apps",
    "packages",
  ])
    .split("\0")
    .filter(Boolean);
  const results = [
    run("format", "vp", ["fmt", "--no-error-on-unmatched-pattern", ...changed]),
    run("check changed", "vp", ["run", "check:changed", nightly.commit, "--concurrency", "3"]),
    run("desktop bundle", "vp", ["run", "build:desktop:bundle"]),
  ];
  if (!sender)
    say("The push sender fails. It doesn't hold back the nightly, but needs its own fix.");
  return results.every(Boolean);
}

const resolutionFile = () =>
  path.resolve(worktree, git(worktree, ["rev-parse", "--git-path", "fork-verify.json"]).trim());

function finish(nightly) {
  const passed = verify(nightly);
  if (passed) {
    git(root, ["worktree", "remove", "--force", worktree]);
    rmSync(logs, { recursive: true, force: true });
  }
  say(
    passed
      ? `Passed on ${nightly.tag}.`
      : `Failed on ${nightly.tag}. The tree it checked is in ${worktree}; make fixes in ${root}.`,
  );
  return passed ? 0 : 1;
}

/** Throws while a conflicted file is still as the conflict left it. */
function assertResolved({ cwd, nightly, conflicts }) {
  for (const name of conflicts) {
    const target = path.join(cwd, name);
    const text = existsSync(target) ? readFileSync(target, "utf8") : "";
    if (/^(<{7}|>{7}|\|{7}) /m.test(text)) throw new Error(`${name} still has conflict markers`);
    // A conflicted catalog has no markers: it is left as upstream's, without the fork's messages.
    if (name.endsWith(".json") && text === git(cwd, ["show", `${nightly.commit}:${name}`]))
      throw new Error(`${name} is still upstream's version; add the fork's messages`);
  }
}

function resolved() {
  const file = existsSync(worktree) ? resolutionFile() : null;
  if (!file || !existsSync(file))
    throw new Error("There is no conflict to finish; run without --resolved");
  const { base, nightly, conflicts } = JSON.parse(readFileSync(file, "utf8"));
  if (git(root, ["rev-parse", "HEAD"]).trim() !== base)
    throw new Error("HEAD moved since the conflict; run without --resolved");
  assertResolved({ cwd: worktree, nightly, conflicts });
  git(worktree, ["add", "-A"]);
  const sha = commitCandidate({ cwd: worktree, base, nightly });
  git(worktree, ["checkout", "--quiet", "--force", "--detach", sha]);
  rmSync(file);
  say(`The resolved sync commit is ${sha}. Take it with: git reset --hard ${sha}`);
  return finish(nightly);
}

async function main() {
  mkdirSync(logs, { recursive: true });
  if (process.argv.includes("--resolved")) return resolved();
  const nightly = await selectNightly({ github, core: { info: say } });
  git(root, [
    "fetch",
    "--quiet",
    "--no-tags",
    "https://github.com/pingdotgg/t3code.git",
    `refs/tags/${nightly.tag}`,
  ]);
  const base = snapshot();
  if (existsSync(worktree)) {
    if (existsSync(resolutionFile()))
      throw new Error(
        `${worktree} holds an unfinished conflict. Finish it with --resolved, or discard it with: git worktree remove --force ${worktree}`,
      );
    git(worktree, ["reset", "--quiet", "--hard"]);
    git(worktree, ["checkout", "--quiet", "--detach", base]);
  } else {
    git(root, ["worktree", "add", "--quiet", "--detach", worktree, base]);
  }
  const state = readState(root, base);
  let sha = base;
  if (!sameNightly(state.nightly, nightly) || state.pendingValidation) {
    const result = createNightlyCandidate({ cwd: worktree, base, nightly });
    if (result.status === "conflict") {
      if (base !== git(root, ["rev-parse", "HEAD"]).trim()) {
        git(root, ["worktree", "remove", "--force", worktree]);
        say(`Conflicts with ${nightly.tag}: ${result.conflicts.join(", ")}`);
        if (result.detail) console.error(result.detail.trim());
        say("Commit or drop your changes, then run this again to resolve them.");
        return 2;
      }
      writeFileSync(
        resolutionFile(),
        JSON.stringify({ base, nightly, conflicts: result.conflicts }),
      );
      say(`Conflicts with ${nightly.tag} in ${worktree}:\n${result.conflicts.join("\n")}`);
      if (result.detail) console.error(result.detail.trim());
      say("Resolve them there, then run this again with --resolved.");
      return 2;
    }
    sha = result.sha;
    if (result.settled.length > 0) say(`Settled automatically: ${result.settled.join(", ")}`);
    git(worktree, ["checkout", "--quiet", "--force", "--detach", sha]);
  }
  return finish(nightly);
}

if (require.main === module)
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`[fork-verify] ${error.message}`);
      process.exit(1);
    },
  );

module.exports = { assertResolved };
