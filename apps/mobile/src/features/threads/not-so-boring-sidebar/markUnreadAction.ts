import { Platform } from "react-native";

import type { AppBarAction, AppBarMenu } from "../../../components/ui/AppBar.types";

export interface MarkUnreadThreadActions {
  readonly markUnreadDisabled: boolean;
  readonly onMarkUnread: () => void;
}

export function appendMarkUnreadThreadAction(input: {
  readonly actions: Array<AppBarAction>;
  readonly menus: Array<AppBarMenu>;
  readonly threadActions: MarkUnreadThreadActions | undefined;
  readonly labels: { readonly markUnread: string; readonly threadActions: string };
}): void {
  if (!input.threadActions) return;
  const { markUnreadDisabled, onMarkUnread } = input.threadActions;
  if (Platform.OS === "android") {
    input.actions.push({
      accessibilityLabel: input.labels.markUnread,
      icon: "circle.fill",
      disabled: markUnreadDisabled,
      onPress: onMarkUnread,
      overflowOnly: true,
    });
    return;
  }
  input.menus.push({
    title: input.labels.threadActions,
    icon: "ellipsis.circle",
    separateBackground: false,
    items: [
      {
        id: "mark-unread",
        title: input.labels.markUnread,
        icon: "circle.fill",
        disabled: markUnreadDisabled,
        onPress: onMarkUnread,
      },
    ],
  });
}
