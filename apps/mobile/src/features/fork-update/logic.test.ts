import { describe, expect, it } from "vite-plus/test";

import { resolveForkUpdate } from "./logic";

const feed = {
  tag_name: "v0.1.18-nightly.20261222.6640",
  body: "Built from `2577d0d`.\n\n<!-- android-version-code: 2026122204 -->\n",
};

describe("resolveForkUpdate", () => {
  it("offers a newer build, including a rebuild on the same nightly", () => {
    expect(resolveForkUpdate(feed, "2026122203")).toEqual({
      versionCode: 2026122204,
      version: "0.1.18-nightly.20261222.6640",
      apkUrl:
        "https://github.com/playcations/t3code/releases/download/v0.1.18-nightly.20261222.6640/T3-Code-0.1.18-nightly.20261222.6640-arm64.apk",
    });
  });

  it("offers nothing when the build is current, unknown, or the feed is unreadable", () => {
    expect(resolveForkUpdate(feed, "2026122204")).toBeNull();
    expect(resolveForkUpdate(feed, null)).toBeNull();
    expect(resolveForkUpdate({ ...feed, body: "no marker" }, "1")).toBeNull();
    expect(resolveForkUpdate({ ...feed, tag_name: "v1/../../x" }, "1")).toBeNull();
    expect(resolveForkUpdate("not json", "1")).toBeNull();
  });
});
