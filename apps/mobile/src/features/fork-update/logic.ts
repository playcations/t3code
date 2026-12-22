import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const RELEASES_URL = "https://github.com/playcations/t3code/releases/download";
/** The publish job rewrites this copy of the newest release's notes after uploading its files. */
export const UPDATE_FEED_URL = `${RELEASES_URL}/update-feed/nightly.json`;

const VERSION_CODE = /<!-- android-version-code: (\d+) -->/;
const decodeFeed = Schema.decodeUnknownOption(
  Schema.Struct({
    tag_name: Schema.String.check(Schema.isPattern(/^v[\w.-]+$/)),
    body: Schema.String,
  }),
);

export interface ForkUpdate {
  readonly versionCode: number;
  readonly version: string;
  readonly apkUrl: string;
}

/**
 * The release to install over this build, or null when it is current. Version codes rise with
 * every build, so a rebuild on the same nightly counts too.
 */
export function resolveForkUpdate(feed: unknown, installedBuild: string | null): ForkUpdate | null {
  const installed = Number(installedBuild);
  const release = Option.getOrNull(decodeFeed(feed));
  const versionCode = Number(VERSION_CODE.exec(release?.body ?? "")?.[1]);
  if (release === null || !(installed > 0) || !(versionCode > installed)) return null;
  const version = release.tag_name.slice(1);
  return {
    versionCode,
    version,
    apkUrl: `${RELEASES_URL}/${release.tag_name}/T3-Code-${version}-arm64.apk`,
  };
}
