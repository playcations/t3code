const assert = require("node:assert/strict");
const { test } = require("node:test");
const { latestVersionCode, nightlyVersion } = require("./fork-android-version.cjs");

test("nightly versions upgrade local APKs, successive builds, and older runs retried later", () => {
  const input = {
    baseVersion: "2.4.1",
    date: "2026-12-04",
    previousCode: 2026120401,
    floor: 2026120401,
    runNumber: 1,
    attempt: 1,
  };
  const first = nightlyVersion(input);
  assert.deepEqual(first, {
    version: "2.4.1-nightly.20261204.1.1",
    versionCode: 2026120402,
    apk: "t3-code-nightly-20261204-1-1.apk",
  });
  assert.equal(
    nightlyVersion({ ...input, previousCode: first.versionCode, runNumber: 2 }).versionCode,
    2026120403,
  );
  const retry = nightlyVersion({ ...input, previousCode: 2026120410, attempt: 2 });
  assert.equal(retry.versionCode, 2026120411);
  assert.equal(retry.apk, "t3-code-nightly-20261204-1-2.apk");
  assert.equal(nightlyVersion({ ...input, date: "2026-12-05" }).versionCode, 2026120501);
  assert.equal(nightlyVersion({ ...input, floor: 2026120505 }).versionCode, 2026120506);
});

test("the previous version code is the highest one any published release notes record", () => {
  const notes = (code) => `Built from x.\n<!-- android-version-code: ${code} -->\n`;
  assert.equal(
    latestVersionCode([
      { draft: false, body: notes(2026121803) },
      { draft: false, body: notes(2026121810) },
      { draft: true, body: notes(2026121899) },
      { draft: false, body: null },
    ]),
    2026121810,
  );
  assert.equal(latestVersionCode([]), 0);
});

test("nightly version generation rejects malformed inputs and Android version-code overflow", () => {
  const input = {
    baseVersion: "2.4.1",
    date: "2026-12-04",
    previousCode: 0,
    floor: 0,
    runNumber: 1,
    attempt: 1,
  };
  for (const change of [
    { baseVersion: "bad\nvalue" },
    { date: "2026-02-30" },
    { previousCode: -1 },
    { floor: NaN },
    { runNumber: 0 },
    { attempt: 0 },
    { previousCode: 2_100_000_000 },
  ]) {
    assert.throws(() => nightlyVersion({ ...input, ...change }));
  }
});
