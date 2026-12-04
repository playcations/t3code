const { execFileSync } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");

const PACKAGE = "com.t3tools.t3code.preview";
const MAX_VERSION_CODE = 2_100_000_000;

function nightlyVersion({ baseVersion, date, previousCode, floor, runNumber, attempt }) {
  if (!/^\d+\.\d+\.\d+$/.test(baseVersion)) throw new Error("Invalid mobile base version");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  )
    throw new Error("Invalid build date");
  for (const value of [previousCode, floor, runNumber, attempt]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid build counter");
  }
  if (runNumber === 0 || attempt === 0) throw new Error("Missing Actions run identity");
  const day = date.replaceAll("-", "");
  const versionCode = Math.max(Number(day) * 100 + 1, previousCode + 1, floor + 1);
  if (versionCode > MAX_VERSION_CODE) throw new Error("Android version code exhausted");
  return {
    version: `${baseVersion}-nightly.${day}.${runNumber}.${attempt}`,
    versionCode,
    apk: `t3-code-nightly-${day}-${runNumber}-${attempt}.apk`,
    tag: `android-preview-${day}-${runNumber}-${attempt}`,
  };
}

async function previousVersionCode(repository) {
  const releases = JSON.parse(
    execFileSync("gh", ["api", `repos/${repository}/releases?per_page=100`], { encoding: "utf8" }),
  );
  const published = releases
    .filter((entry) => !entry.draft)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  for (const release of published) {
    const asset = release.assets.find((entry) => entry.name === "build-info.json");
    if (!asset) continue;
    const response = await fetch(asset.browser_download_url, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error("Could not read the previous APK metadata");
    const metadata = await response.json();
    if (metadata.package !== PACKAGE) continue;
    if (!Number.isSafeInteger(metadata.versionCode) || metadata.versionCode < 1)
      throw new Error("The previous APK has an invalid version code");
    return metadata.versionCode;
  }
  return 0;
}

if (require.main === module) {
  (async () => {
    const source = readFileSync("apps/mobile/app.config.ts", "utf8");
    const baseVersion = /version: repoEnv\.T3CODE_MOBILE_VERSION \?\? "([^"]+)"/.exec(source)?.[1];
    const next = nightlyVersion({
      baseVersion,
      date: new Date().toISOString().slice(0, 10),
      previousCode: await previousVersionCode(process.env.GITHUB_REPOSITORY),
      floor: Number(process.env.VERSION_CODE_FLOOR),
      runNumber: Number(process.env.GITHUB_RUN_NUMBER),
      attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    });
    appendFileSync(
      process.env.GITHUB_ENV,
      `T3CODE_MOBILE_VERSION=${next.version}\nFORK_ANDROID_VERSION_CODE=${next.versionCode}\nFORK_ANDROID_APK_NAME=${next.apk}\nFORK_ANDROID_TAG=${next.tag}\n`,
    );
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${next.version}\nversion_code=${next.versionCode}\napk=${next.apk}\ntag=${next.tag}\n`,
    );
    console.log(`Building ${next.version} (${next.versionCode})`);
  })().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { nightlyVersion };
