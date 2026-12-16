import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { CollapsibleSectionHeader } from "../../ui/collapsible-section-header";
import { SHELF_EXPANDED_KEY, type NotSoBoringShelfKind } from "./logic";
import { updateNotSoBoringPreferences } from "./preferences";
import type { useNotSoBoringSidebar } from "./useNotSoBoringSidebar";

type NotSoBoringHeaderKind = "pinned" | NotSoBoringShelfKind;

function NotSoBoringShelfHeader(props: {
  kind: NotSoBoringHeaderKind;
  count: number;
  expanded: boolean;
}) {
  const gt = useGT();
  const label = {
    pinned: gt({ context: "sidebar section" })`Pinned`,
    needsYou: gt({ context: "thread list section" })`Needs you`,
    failed: gt({ context: "thread list section" })`Failed`,
    completed: gt({ context: "thread list section" })`Completed`,
    working: gt({ context: "sidebar section" })`Working`,
  }[props.kind];
  return (
    <li data-thread-selection-safe className="relative mx-0.5 h-8 list-none">
      <CollapsibleSectionHeader
        data-sidebar-row={`shelf:not-so-boring-${props.kind}`}
        data-testid={`sidebar-not-so-boring-${props.kind}-toggle`}
        expanded={props.expanded}
        onClick={() =>
          updateNotSoBoringPreferences({
            [props.kind === "pinned" ? "pinnedShelfExpanded" : SHELF_EXPANDED_KEY[props.kind]]:
              !props.expanded,
          })
        }
        accessory={<span className="font-normal tabular-nums">{props.count}</span>}
      >
        {label}
      </CollapsibleSectionHeader>
    </li>
  );
}

type NotSoBoringSidebar = ReturnType<typeof useNotSoBoringSidebar<EnvironmentThreadShell>>;

/** The Pinned heading, above the pinned rows. */
export function renderNotSoBoringPinnedHeader(notSoBoring: NotSoBoringSidebar): ReactNode {
  return notSoBoring.pinnedHeader === null ? null : (
    <NotSoBoringShelfHeader
      key="not-so-boring-pinned"
      kind="pinned"
      count={notSoBoring.pinnedHeader.count}
      expanded={notSoBoring.pinnedHeader.expanded}
    />
  );
}

/** The status shelves between Pinned and the project folders. */
export function renderNotSoBoringShelves(
  notSoBoring: NotSoBoringSidebar,
  renderRow: (thread: EnvironmentThreadShell) => ReactNode,
): ReactNode[] {
  return notSoBoring.shelves.flatMap((shelf) => [
    <NotSoBoringShelfHeader
      key={`not-so-boring-${shelf.kind}`}
      kind={shelf.kind}
      count={shelf.count}
      expanded={shelf.expanded}
    />,
    ...shelf.threads.map(renderRow),
  ]);
}
