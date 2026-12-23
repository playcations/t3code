import { msg, part, plural, useGT, useMessages } from "gt-react-native";
import { memo } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { cn } from "../../../lib/cn";
import {
  notSoBoringListItemsAreEqual,
  type NotSoBoringListItem,
  type NotSoBoringShelfListItem,
} from "./logic";
import { toggleNotSoBoringShelf } from "./preferences";

const SHELF_COPY = {
  pinned: {
    label: msg({ context: "thread list section" })`Pinned`,
    count: ({ count }: { count: number }) =>
      msg`${plural(
        { count },
        {
          one: part`${{ count }} pinned thread`,
          other: part`${{ count }} pinned threads`,
        },
      )}`,
    collapse: msg("Collapses the pinned threads."),
    expand: msg("Expands the pinned threads."),
  },
  needsYou: {
    label: msg({ context: "thread list section" })`Needs you`,
    count: ({ count }: { count: number }) =>
      msg`${plural(
        { count },
        {
          one: part`${{ count }} needs-you thread`,
          other: part`${{ count }} needs-you threads`,
        },
      )}`,
    collapse: msg("Collapses the needs-you threads."),
    expand: msg("Expands the needs-you threads."),
  },
  failed: {
    label: msg({ context: "thread list section" })`Failed`,
    count: ({ count }: { count: number }) =>
      msg`${plural(
        { count },
        {
          one: part`${{ count }} failed thread`,
          other: part`${{ count }} failed threads`,
        },
      )}`,
    collapse: msg("Collapses the failed threads."),
    expand: msg("Expands the failed threads."),
  },
  completed: {
    label: msg({ context: "thread list section" })`Completed`,
    count: ({ count }: { count: number }) =>
      msg`${plural(
        { count },
        {
          one: part`${{ count }} completed thread`,
          other: part`${{ count }} completed threads`,
        },
      )}`,
    collapse: msg("Collapses the completed threads."),
    expand: msg("Expands the completed threads."),
  },
  working: {
    label: msg({ context: "thread list section" })`Working`,
    count: ({ count }: { count: number }) =>
      msg`${plural(
        { count },
        {
          one: part`${{ count }} working thread`,
          other: part`${{ count }} working threads`,
        },
      )}`,
    collapse: msg("Collapses the working threads."),
    expand: msg("Expands the working threads."),
  },
} as const;

const STATUS_COUNT_STYLE = {
  working: {
    icon: "circle.dashed" as const,
    textClassName: "text-adaptive-sky-600-400",
    tintClassName: "accent-adaptive-sky-600-400",
  },
  completed: {
    icon: "checkmark" as const,
    textClassName: "text-adaptive-emerald-700-300",
    tintClassName: "accent-adaptive-emerald-700-300",
  },
} as const;

const NotSoBoringShelfHeader = memo(
  function NotSoBoringShelfHeader(props: {
    readonly item: NotSoBoringShelfListItem;
    readonly pane?: "screen" | "sidebar";
  }) {
    const m = useMessages();
    const { item } = props;
    const copy = SHELF_COPY[item.kind];
    const sidebarPane = props.pane === "sidebar";
    const textToneClassName = sidebarPane
      ? "text-drawer-foreground-muted"
      : "text-foreground-muted";
    const statusStyle =
      item.showStatusCount &&
      !item.expanded &&
      (item.kind === "working" || item.kind === "completed")
        ? STATUS_COUNT_STYLE[item.kind]
        : null;

    return (
      <Pressable
        accessibilityHint={m(item.expanded ? copy.collapse : copy.expand)}
        accessibilityLabel={m(copy.count({ count: item.count }))}
        accessibilityRole="button"
        accessibilityState={{
          disabled: item.disabled,
          expanded: item.expanded,
        }}
        className={cn("min-h-8 flex-row items-center gap-2", sidebarPane ? "px-3" : "px-5")}
        disabled={item.disabled}
        onPress={() => toggleNotSoBoringShelf(item.kind)}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        <Text
          className={cn("min-w-0 flex-1 text-xs font-t3-medium", textToneClassName)}
          numberOfLines={1}
        >
          {m(copy.label)}
        </Text>
        {statusStyle ? (
          <View className="flex-row items-center gap-0.5">
            <SymbolView
              name={statusStyle.icon}
              size={12}
              tintColorClassName={statusStyle.tintClassName}
              type="monochrome"
              weight="semibold"
            />
            <Text className={cn("text-xs font-t3-medium tabular-nums", statusStyle.textClassName)}>
              {item.count}
            </Text>
          </View>
        ) : (
          <Text className={cn("shrink-0 text-xs tabular-nums", textToneClassName)}>
            {item.count}
          </Text>
        )}
        <SymbolView
          name="chevron.down"
          size={12}
          tintColorClassName={
            sidebarPane ? "accent-drawer-foreground-muted" : "accent-foreground-muted"
          }
          type="monochrome"
          style={{ transform: [{ rotate: item.expanded ? "0deg" : "-90deg" }] }}
        />
      </Pressable>
    );
    // Every list update builds new items, so compare what the header shows.
  },
  (previous, next) =>
    previous.pane === next.pane && notSoBoringListItemsAreEqual(previous.item, next.item),
);

const NotSoBoringActiveDivider = memo(function NotSoBoringActiveDivider(props: {
  readonly pane?: "screen" | "sidebar";
}) {
  const gt = useGT();
  const sidebarPane = props.pane === "sidebar";
  return (
    <View
      className={cn("flex-row items-center gap-2 pb-1.5 pt-2.5", sidebarPane ? "px-3" : "px-5")}
    >
      <Text
        className={cn(
          "text-xs font-t3-medium",
          sidebarPane ? "text-drawer-foreground-muted" : "text-foreground-muted",
        )}
      >
        {gt`Active`}
      </Text>
      <View className={cn("h-px flex-1", sidebarPane ? "bg-drawer-border" : "bg-border")} />
    </View>
  );
});

export function renderNotSoBoringListItem(item: NotSoBoringListItem, pane: "screen" | "sidebar") {
  return item.type === "fork-nsb-active-divider" ? (
    <NotSoBoringActiveDivider pane={pane} />
  ) : (
    <NotSoBoringShelfHeader item={item} pane={pane} />
  );
}
