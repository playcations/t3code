const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");

const read = (path) => readFileSync(join(__dirname, "..", path), "utf8");

function jobs(path) {
  const body = read(path).split(/^jobs:\n/m)[1];
  const found = {};
  for (const block of body.split(/^(?=  [\w-]+:\n)/m)) {
    const name = /^  ([\w-]+):\n/.exec(block)?.[1];
    if (name) found[name] = block;
  }
  return found;
}

const steps = (block) => block.split(/^ {4,6}- /m).slice(1);
const runsProjectCode = (block) => /setup-vp@|setup-ci-deps|\b(?:vp|pnpm|npm|npx|eas) /.test(block);

const workflows = ["workflows/fork-android-preview.yml", "workflows/fork-desktop-windows.yml"];

test("fork Android signing runs only on the fork's main and publishes without build secrets", () => {
  const workflow = read("workflows/fork-android-preview.yml");
  const { build, publish } = jobs("workflows/fork-android-preview.yml");
  assert.doesNotMatch(workflow.split(/^jobs:\n/m)[0], /pull_request/);
  assert.match(
    build,
    /github\.repository == 'playcations\/t3code' && github\.ref == 'refs\/heads\/main'/,
  );
  assert.match(build, /^ {6}contents: read$/m);
  assert.doesNotMatch(publish, /secrets\.|actions\/checkout|setup-ci-deps|gradlew/);
  assert.match(publish, /^ {4}needs: \[prepare, build, desktop\]$/m);
  assert.match(publish, /sha256sum --check SHA256SUMS\.txt/);
  assert.doesNotMatch(workflow, /FCM_SERVICE_ACCOUNT|FIREBASE_SERVICE_ACCOUNT/);
});

test("the fork Windows desktop build gets only the public app config", () => {
  const { desktop } = jobs("workflows/fork-android-preview.yml");
  assert.match(
    desktop,
    /github\.repository == 'playcations\/t3code' && github\.ref == 'refs\/heads\/main'/,
  );
  assert.match(desktop, /^ {6}contents: read$/m);
  assert.doesNotMatch(desktop, /secrets: inherit/);
  const passed = [...desktop.matchAll(/secrets\.(\w+)/g)].map((match) => match[1]);
  assert.deepEqual(passed, ["FORK_ANDROID_PUBLIC_ENV"]);
  const { build } = jobs("workflows/fork-desktop-windows.yml");
  assert.match(build, /^ {6}contents: read$/m);
  assert.doesNotMatch(
    read("workflows/fork-desktop-windows.yml"),
    /^ {2}(?:push|pull_request|schedule)/m,
  );
});

for (const path of workflows) {
  test(`${path}: no job that installs or builds can push to the repository`, () => {
    for (const [name, block] of Object.entries(jobs(path))) {
      if (/^ {4}uses: /m.test(block)) continue;
      const writes = /contents: write|write-all|create-github-app-token/.test(block);
      assert.match(block, /^ {4}permissions:\n/m, `${name} declares its permissions`);
      assert.ok(!(writes && runsProjectCode(block)), `${name} holds a write token and runs code`);
    }
  });
}

test("jobs that push run this workflow's own actions", () => {
  for (const file of workflows) {
    for (const [name, block] of Object.entries(jobs(file))) {
      if (!/contents: write|create-github-app-token/.test(block)) continue;
      const jobSteps = steps(block);
      const checkout = jobSteps.findIndex((step) => /^ +ref: .*\b(?:inputs|needs)\./m.test(step));
      if (checkout === -1) continue;
      const local = jobSteps.slice(checkout).filter((step) => /^ +uses: \.\//m.test(step));
      assert.equal(local.length, 0, `${file} ${name} runs a local action from another checkout`);
    }
  }
});
