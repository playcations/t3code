const { execFileSync } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");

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
  };
}

// Each release's notes end with this hidden marker, written by the publish job.
const VERSION_CODE_MARKER = /<!-- android-version-code: (\d+) -->/;

function latestVersionCode(releases) {
  return Math.max(
    0,
    ...releases
      .filter((entry) => !entry.draft)
      .map((entry) => Number(VERSION_CODE_MARKER.exec(entry.body ?? "")?.[1] ?? 0)),
  );
}

if (require.main === module) {
  try {
    const source = readFileSync("apps/mobile/app.config.ts", "utf8");
    const baseVersion = /version: repoEnv\.T3CODE_MOBILE_VERSION \?\? "([^"]+)"/.exec(source)?.[1];
    const next = nightlyVersion({
      baseVersion,
      date: new Date().toISOString().slice(0, 10),
      previousCode: latestVersionCode(
        JSON.parse(
          execFileSync(
            "gh",
            ["api", `repos/${process.env.GITHUB_REPOSITORY}/releases?per_page=100`],
            {
              encoding: "utf8",
            },
          ),
        ),
      ),
      floor: Number(process.env.VERSION_CODE_FLOOR),
      runNumber: Number(process.env.GITHUB_RUN_NUMBER),
      attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    });
    appendFileSync(
      process.env.GITHUB_ENV,
      `T3CODE_MOBILE_VERSION=${next.version}\nFORK_ANDROID_VERSION_CODE=${next.versionCode}\nFORK_ANDROID_APK_NAME=${next.apk}\n`,
    );
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${next.version}\nversion_code=${next.versionCode}\napk=${next.apk}\n`,
    );
    console.log(`Building ${next.version} (${next.versionCode})`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { latestVersionCode, nightlyVersion };
