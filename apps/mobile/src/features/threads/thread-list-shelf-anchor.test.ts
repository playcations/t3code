import { expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => ({ View: () => null }));

import { insertThreadListShelfSpacer } from "./thread-list-shelf-anchor";

it("keeps Working and project folders above the bottom shelves in the grouped layout", () => {
  for (const bottom of ["v2-snoozed-shelf", "v2-settled-shelf"]) {
    const items = [
      "v2-inbox-shelf",
      "v2-working-shelf",
      "v2-thread",
      "v2-project-header",
      "v2-thread",
      bottom,
    ].map((type) => ({ type }));
    expect(insertThreadListShelfSpacer(items).map((item) => item.type)).toEqual([
      "v2-inbox-shelf",
      "v2-working-shelf",
      "v2-thread",
      "v2-project-header",
      "v2-thread",
      "v2-shelf-spacer",
      bottom,
    ]);
    expect(insertThreadListShelfSpacer(items.slice(0, -1))).toEqual(items.slice(0, -1));
  }
  expect(
    insertThreadListShelfSpacer([{ type: "v2-thread" }, { type: "v2-working-shelf" }]).map(
      (item) => item.type,
    ),
  ).toEqual(["v2-thread", "v2-shelf-spacer", "v2-working-shelf"]);
});
