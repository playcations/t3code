const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const {
  createNightlyCandidate,
  prepareNightly,
  sameNightly,
  settleForkInsertions,
} = require("./fork-nightly-sync.cjs");
const { mergeCatalog, formatMergedCatalog } = require("./fork-catalog-merge.cjs");

// shared.txt as each side leaves it; the default is a fork edit upstream also edited.
const EDIT_CONFLICT = { base: "base\n", fork: "fork change\n", upstream: "upstream change\n" };

async function repository(
  run,
  conflict = null,
  pendingValidation = false,
  releaseUnreleased = false,
) {
  const cwd = mkdtempSync(join(tmpdir(), "fork-nightly-test-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  const write = (file, content) => writeFileSync(join(cwd, file), content);
  const commit = (message) => {
    git("add", ".");
    git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "--quiet", "--initial-branch=main");
    git("config", "user.name", "test");
    git("config", "user.email", "test@example.com");
    write("upstream.txt", "published\n");
    write("shared.txt", conflict?.base ?? "base\n");
    mkdirSync(join(cwd, "apps/mobile/src/i18n/translations"), { recursive: true });
    write(
      "apps/mobile/src/i18n/translations/en.json",
      JSON.stringify({ existing: "Keep", obsolete: "Old" }),
    );
    mkdirSync(join(cwd, ".github/workflows"), { recursive: true });
    write(".github/workflows/build.yml", "name: upstream original\n");
    const released = commit("published nightly");
    write("unreleased.txt", "must not ship\n");
    const unreleased = commit("unreleased upstream work");
    git("rm", "unreleased.txt");
    write("fork.txt", "personal feature\n");
    write(
      "apps/mobile/src/i18n/translations/en.json",
      JSON.stringify({ existing: "Keep", obsolete: "Old", folder: ["Project ", ["name"]] }),
    );
    write(".github/workflows/build.yml", "name: personal fork build\n");
    if (conflict) write("shared.txt", conflict.fork);
    mkdirSync(join(cwd, ".github"), { recursive: true });
    const pinned = {
      repository: "pingdotgg/t3code",
      tag: "v0.1.0-nightly.20260101.1",
      commit: released,
      url: "https://github.com/pingdotgg/t3code/releases/tag/v0.1.0-nightly.20260101.1",
    };
    write(
      ".github/fork-nightly.json",
      JSON.stringify({ schemaVersion: 1, nightly: pinned, pendingValidation }),
    );
    const base = commit("align released tree and add fork feature");
    git("checkout", "--quiet", "--detach", releaseUnreleased ? unreleased : released);
    write("upstream.txt", "next published nightly\n");
    write(
      "apps/mobile/src/i18n/translations/en.json",
      JSON.stringify({ existing: "Keep", shelf: "Settled" }),
    );
    write(".github/workflows/build.yml", "name: upstream revised build\n");
    if (conflict) {
      if (conflict.upstream === null) git("rm", "shared.txt");
      else write("shared.txt", conflict.upstream);
    }
    const next = commit("new published nightly");
    git("checkout", "--quiet", "main");
    const nightly = { ...pinned, tag: "v0.1.0-nightly.20260102.2", commit: next };
    return await run({ cwd, git, base, released, unreleased, pinned, nightly });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("nightly candidates preserve fork changes and history while excluding unreleased upstream files", () =>
  repository(({ cwd, git, base, unreleased, nightly }) => {
    const candidate = createNightlyCandidate({ cwd, base, nightly });
    assert.equal(candidate.status, "candidate");
    assert.equal(git("show", `${candidate.sha}:fork.txt`), "personal feature");
    assert.equal(git("show", `${candidate.sha}:upstream.txt`), "next published nightly");
    assert.deepEqual(
      JSON.parse(git("show", `${candidate.sha}:apps/mobile/src/i18n/translations/en.json`)),
      {
        existing: "Keep",
        shelf: "Settled",
        folder: ["Project ", ["name"]],
      },
    );
    assert.equal(
      git("show", `${candidate.sha}:.github/workflows/build.yml`),
      "name: personal fork build",
    );
    assert.equal(git("diff", "--name-only", base, candidate.sha, "--", ".github/workflows"), "");
    assert.equal(git("ls-tree", candidate.sha, "unreleased.txt"), "");
    git("merge-base", "--is-ancestor", base, candidate.sha);
    git("merge-base", "--is-ancestor", unreleased, candidate.sha);
    assert.equal(git("rev-parse", "main"), base);
    const state = JSON.parse(git("show", `${candidate.sha}:.github/fork-nightly.json`));
    assert.deepEqual(state.nightly, nightly);
    assert.equal(state.pendingValidation, false);
    git("update-ref", "refs/heads/main", candidate.sha, base);
    assert.equal(git("rev-parse", "main"), candidate.sha);
  }));

test("a conflicting fork patch creates no candidate and leaves main intact", () =>
  repository(({ cwd, git, base, nightly }) => {
    const result = createNightlyCandidate({ cwd, base, nightly });
    assert.equal(result.status, "conflict");
    assert.deepEqual(result.conflicts, ["shared.txt"]);
    assert.equal(result.sha, undefined);
    assert.equal(git("rev-parse", "main"), base);
  }, EDIT_CONFLICT));

test("a fork edit to a file upstream deleted names the missing file in conflicts", () =>
  repository(
    ({ cwd, git, base, nightly }) => {
      const result = createNightlyCandidate({ cwd, base, nightly });
      assert.equal(result.status, "conflict");
      assert.deepEqual(result.conflicts, ["shared.txt"]);
      assert.equal(result.sha, undefined);
      assert.equal(git("rev-parse", "main"), base);
    },
    { base: "base\n", fork: "fork change\n", upstream: null },
  ));

test("lines the fork only added survive upstream changing the lines beside them", () =>
  repository(
    ({ cwd, git, base, nightly }) => {
      const candidate = createNightlyCandidate({ cwd, base, nightly });
      assert.equal(candidate.status, "candidate");
      assert.deepEqual(candidate.settled, ["shared.txt"]);
      assert.equal(
        git("show", `${candidate.sha}:shared.txt`),
        [
          "import a",
          "import fork",
          "import c",
          "row boring",
          "row fork",
          "row upstream",
          "end",
        ].join("\n"),
      );
      assert.match(git("log", "-1", "--format=%b", candidate.sha), /- shared\.txt/);
    },
    {
      base: "import a\nimport b\nimport c\nrow boring\nend\n",
      fork: "import a\nimport b\nimport fork\nimport c\nrow boring\nrow fork\nend\n",
      upstream: "import a\nimport c\nrow boring\nrow upstream\nend\n",
    },
  ));

test("a fork line between lines upstream changed still needs a person", () => {
  const conflict = (upstream, original, fork) =>
    [
      `${"<".repeat(23)} upstream`,
      ...upstream,
      `${"|".repeat(23)} base`,
      ...original,
      "=".repeat(23),
      ...fork,
      `${">".repeat(23)} fork`,
      "",
    ].join("\n");
  assert.equal(settleForkInsertions(conflict(["x2", "y2"], ["x", "y"], ["x", "fork", "y"])), null);
  assert.equal(settleForkInsertions(conflict(["x2"], ["x"], ["x fork"])), null);
  assert.deepEqual(settleForkInsertions(conflict([], ["x"], ["x", "fork"])), {
    text: "fork\n",
    conflicts: 1,
  });
});

test("a fork with only CI or catalog customizations can still follow a new nightly", async () => {
  for (const catalogOnly of [false, true]) {
    await repository(({ cwd, git, nightly }) => {
      git("rm", "fork.txt");
      if (!catalogOnly)
        git(
          "restore",
          `--source=${git("rev-parse", "HEAD~2")}`,
          "--staged",
          "--worktree",
          "--",
          "apps/mobile/src/i18n/translations",
        );
      git("commit", "--quiet", "-m", "keep only CI or catalog customizations");
      const base = git("rev-parse", "HEAD");
      const candidate = createNightlyCandidate({ cwd, base, nightly });
      assert.equal(candidate.status, "candidate");
      assert.equal(git("show", `${candidate.sha}:upstream.txt`), "next published nightly");
      assert.equal(
        git("show", `${candidate.sha}:.github/workflows/build.yml`),
        "name: personal fork build",
      );
      assert.equal(git("rev-parse", "main"), base);
    });
  }
});

test("catalog merges keep independent messages and refuse competing edits or delete/edit conflicts", () => {
  assert.deepEqual(mergeCatalog({ a: "Before" }, { a: "Fork" }, { a: "Upstream" }).conflicts, [
    "a",
  ]);
  assert.deepEqual(mergeCatalog({ a: "Before" }, {}, { a: "Changed" }).conflicts, ["a"]);
  assert.deepEqual(mergeCatalog({}, { a: ["Same", ["count"]] }, { a: ["Same", ["count"]] }), {
    catalog: { a: ["Same", ["count"]] },
    conflicts: [],
  });
  const fork = '{\n  "folder": ["Project ", ["name"]]\n}\n';
  const upstream = '{\n  "shelf": "Settled"\n}\n';
  const merged = mergeCatalog({}, JSON.parse(fork), JSON.parse(upstream));
  assert.equal(
    formatMergedCatalog(merged.catalog, fork, upstream),
    '{\n  "shelf": "Settled",\n  "folder": ["Project ", ["name"]]\n}\n',
  );
});

test("initial validation of the pinned nightly changes only its pending marker", () =>
  repository(
    ({ cwd, git, base, pinned }) => {
      const candidate = createNightlyCandidate({ cwd, base, nightly: pinned });
      assert.equal(candidate.status, "candidate");
      assert.equal(git("diff", "--name-only", base, candidate.sha), ".github/fork-nightly.json");
      assert.equal(git("rev-parse", "main"), base);
    },
    false,
    true,
  ));

test("an upstream change previously kept out is included once it ships in a nightly", () =>
  repository(
    ({ cwd, git, base, nightly }) => {
      const candidate = createNightlyCandidate({ cwd, base, nightly });
      assert.equal(candidate.status, "candidate");
      assert.equal(git("show", `${candidate.sha}:unreleased.txt`), "must not ship");
      assert.equal(git("show", `${candidate.sha}:fork.txt`), "personal feature");
    },
    false,
    false,
    true,
  ));

test("scheduled checks skip an already current nightly while direct pushes still build", async () => {
  for (const eventName of ["schedule", "push", "workflow_dispatch"]) {
    await repository(async ({ cwd, base, pinned }) => {
      const outputs = {};
      const result = await prepareNightly({
        cwd,
        context: { repo: { owner: "playcations", repo: "t3code" }, eventName, sha: base },
        core: {
          info() {},
          setOutput: (key, value) => {
            outputs[key] = value;
          },
        },
        github: {
          graphql: async () => ({
            repository: {
              releases: {
                nodes: [
                  { tagName: pinned.tag, isDraft: false, publishedAt: "2026-01-01T00:00:00Z" },
                ],
                pageInfo: { hasNextPage: false },
              },
            },
          }),
          rest: { repos: { getCommit: async () => ({ data: { sha: pinned.commit } }) } },
        },
      });
      assert.equal(result.status, eventName === "schedule" ? "no-change" : "direct");
      assert.equal(outputs.ready, String(eventName !== "schedule"));
      assert.equal(outputs.nightly_sha, pinned.commit);
    });
  }
});

test("superseded pushes and other repositories cannot start a nightly candidate", async () => {
  await repository(async ({ cwd, base }) => {
    const common = {
      cwd,
      github: {},
      core: { setOutput() {} },
      context: {
        repo: { owner: "playcations", repo: "t3code" },
        eventName: "push",
        sha: "a".repeat(40),
      },
    };
    assert.equal((await prepareNightly(common)).status, "superseded");
    await assert.rejects(
      prepareNightly({
        ...common,
        context: { ...common.context, sha: base, repo: { owner: "pingdotgg", repo: "t3code" } },
      }),
      /personal fork/,
    );
  });
  assert.equal(sameNightly({ tag: "a", commit: "b" }, { tag: "a", commit: "b" }), true);
  assert.equal(sameNightly({ tag: "a", commit: "b" }, { tag: "new", commit: "b" }), false);
});

const workflow = readFileSync(join(__dirname, "../workflows/fork-android-preview.yml"), "utf8");
function script(id) {
  const marker = `        id: ${id}\n`;
  const body = workflow.slice(workflow.indexOf(marker));
  assert.ok(body.startsWith(marker));
  const source = body
    .split(/^ {10}script: \|\n/m)[1]
    .split(/^ {0,11}\S/m)[0]
    .replace(/^ {12}/gm, "");
  return new (Object.getPrototypeOf(async () => {}).constructor)(
    "github",
    "context",
    "core",
    "process",
    source,
  );
}

test("publication and promotion preserve a main branch advanced during the build", async () => {
  const base = "a".repeat(40),
    built = "b".repeat(40),
    newer = "c".repeat(40);
  for (const current of [base, built, newer]) {
    const writes = [],
      deleted = [],
      outputs = {};
    const github = {
      rest: {
        git: {
          getRef: async () => ({ data: { object: { sha: current } } }),
          updateRef: async (input) => {
            writes.push(input);
          },
          deleteRef: async (input) => {
            deleted.push(input.ref);
          },
        },
      },
    };
    const context = { repo: { owner: "playcations", repo: "t3code" }, runId: 123 };
    const core = {
      warning() {},
      setOutput: (key, value) => {
        outputs[key] = value;
      },
    };
    const process = {
      env: {
        BUILT_SHA: built,
        BASE_SHA: base,
        IS_SYNC: "true",
        SYNC_BRANCH: "automation/nightly-123-1",
        GITHUB_RUN_ATTEMPT: "1",
      },
    };
    await script("current")(github, context, core, process);
    assert.equal(outputs.ready, String(current !== newer));
    await script("promote")(github, context, core, process);
    assert.equal(outputs.promoted, String(current !== newer));
    assert.equal(writes.length, Number(current === base));
    if (writes.length)
      assert.deepEqual(writes[0], { ...context.repo, ref: "heads/main", sha: built, force: false });
    assert.equal(deleted.length, Number(current !== newer));
  }
});

test("nightly failures update one tracking issue and recovery closes it", async () => {
  for (const existing of [
    undefined,
    { number: 7, title: "Upstream nightly sync needs attention", body: "old report" },
  ]) {
    const created = [],
      updated = [],
      comments = [];
    const github = {
      rest: {
        issues: {
          listForRepo: async () => ({ data: existing ? [existing] : [] }),
          createLabel: async () => {},
          create: async (input) => {
            created.push(input);
          },
          update: async (input) => {
            updated.push(input);
          },
          createComment: async (input) => {
            comments.push(input);
          },
        },
      },
    };
    const context = {
      repo: { owner: "playcations", repo: "t3code" },
      serverUrl: "https://github.com",
      runId: 123,
    };
    const env = {
      PREPARE_RESULT: "failure",
      BUILD_RESULT: "skipped",
      PUBLISH_RESULT: "skipped",
      SYNC_STATUS: "conflict",
      NIGHTLY_TAG: "v0.1.0-nightly.20260101.1",
      NIGHTLY_SHA: "a".repeat(40),
      BASE_SHA: "b".repeat(40),
      CONFLICTS: JSON.stringify(["apps/mobile/thread.tsx"]),
      PRIVATE_CREDENTIAL: "must-stay-private",
    };
    await script("report")(github, context, {}, { env });
    assert.equal(created.length, Number(!existing));
    assert.equal(updated.length, Number(Boolean(existing)));
    const body = (created[0] ?? updated[0]).body;
    assert.ok(body.includes(env.NIGHTLY_TAG) && body.includes("apps/mobile/thread.tsx"));
    assert.ok(!body.includes(env.PRIVATE_CREDENTIAL));
    if (existing) {
      await script("report")(
        github,
        context,
        {},
        {
          env: {
            ...env,
            PREPARE_RESULT: "success",
            BUILD_RESULT: "success",
            PUBLISH_RESULT: "success",
            PUBLISHED: "true",
            PROMOTED: "true",
            RELEASE_URL: "https://github.com/playcations/t3code/releases/tag/test",
          },
        },
      );
      assert.equal(comments.length, 1);
      assert.equal(updated.at(-1).state, "closed");
    }
  }
});

test("workflow reuses a stable Android cache key, uses 1-day artifact retention, and prunes stale storage", async () => {
  const workflow = readFileSync(
    join(__dirname, "..", "workflows", "fork-android-preview.yml"),
    "utf8",
  );
  assert.match(
    workflow,
    /key: fork-android-\$\{\{ runner\.os \}\}-\$\{\{ hashFiles\('pnpm-lock\.yaml', 'apps\/mobile\/app\.config\.ts'\) \}\}\n/,
  );
  assert.match(workflow, /retention-days: 1\n/);

  const deletedArtifacts = [],
    deletedCaches = [],
    warnings = [];
  const github = {
    rest: {
      actions: {
        listWorkflowRunArtifacts: async () => ({
          data: {
            artifacts: [
              { id: 10, name: "fork-android-123-1", expired: false },
              { id: 11, name: "other-artifact", expired: false },
              { id: 12, name: "fork-desktop-123-1", expired: false },
            ],
          },
        }),
        deleteArtifact: async ({ artifact_id }) => {
          deletedArtifacts.push(artifact_id);
        },
        getActionsCacheList: async () => ({
          data: {
            actions_caches: [
              { id: 1, key: "fork-android-Linux-old", created_at: "2026-12-07T00:00:00Z" },
              { id: 2, key: "fork-android-Linux-new", created_at: "2026-12-08T00:00:00Z" },
              { id: 3, key: "pnpm-full-v1-old", created_at: "2026-12-07T00:00:00Z" },
              { id: 4, key: "pnpm-full-v1-new", created_at: "2026-12-08T00:00:00Z" },
              { id: 5, key: "unrelated-cache", created_at: "2026-12-01T00:00:00Z" },
            ],
          },
        }),
        deleteActionsCacheById: async ({ cache_id }) => {
          deletedCaches.push(cache_id);
        },
      },
    },
  };
  const context = { repo: { owner: "playcations", repo: "t3code" }, runId: 123 };
  const core = { warning: (msg) => warnings.push(msg) };

  await script("cleanup")(github, context, core, {
    env: { DELETE_ARTIFACT: "false", RUN_SUFFIX: "-123-1" },
  });
  assert.deepEqual(deletedArtifacts, []);
  assert.deepEqual(deletedCaches, [1, 3]);

  deletedCaches.length = 0;
  await script("cleanup")(github, context, core, {
    env: { DELETE_ARTIFACT: "true", RUN_SUFFIX: "-123-1" },
  });
  assert.deepEqual(deletedArtifacts, [10, 12]);
  assert.deepEqual(deletedCaches, [1, 3]);
  assert.deepEqual(warnings, []);
});
