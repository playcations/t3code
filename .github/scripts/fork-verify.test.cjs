const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { assertResolved } = require("./fork-verify.cjs");

test("a conflict is not resolved while markers or upstream's untouched catalog remain", () => {
  const cwd = mkdtempSync(join(tmpdir(), "fork-verify-test-"));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = (file, content) => writeFileSync(join(cwd, file), content);
  try {
    git("init", "--quiet");
    write("en.json", '{ "a": "Upstream" }\n');
    git("add", ".");
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "--quiet",
      "-m",
      "nightly",
    );
    const nightly = { commit: git("rev-parse", "HEAD") };
    const check = (...conflicts) => assertResolved({ cwd, nightly, conflicts });

    write("view.tsx", "<<<<<<< ours\nup\n=======\nfork\n>>>>>>> theirs\n");
    assert.throws(() => check("view.tsx"), /conflict markers/);
    write("view.tsx", "up\nfork\n");
    check("view.tsx");

    assert.throws(() => check("en.json"), /still upstream's/);
    write("en.json", '{ "a": "Fork" }\n');
    check("en.json");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
