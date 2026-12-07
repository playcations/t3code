import { msg } from "gt-react-native";

export const NOT_SO_BORING_SETTINGS_SEARCH_TERMS = [
  msg({ context: "settings search keyword" })`not-so-boring sidebar`,
  msg({ context: "settings search keyword" })`needs you`,
  msg({ context: "settings search keyword" })`failed section`,
  msg({ context: "settings search keyword" })`completed section`,
  msg({ context: "settings search keyword" })`collapsible pinned`,
] as const;

export const NOT_SO_BORING_SHELF_KINDS = [
  "pinned",
  "needsYou",
  "failed",
  "completed",
  "working",
] as const;

export type NotSoBoringShelfKind = (typeof NOT_SO_BORING_SHELF_KINDS)[number];

export interface NotSoBoringPreferences {
  readonly enabled: boolean;
  readonly needsYouShelfEnabled: boolean;
  readonly failedShelfEnabled: boolean;
  readonly completedShelfEnabled: boolean;
  readonly keepWorkingShelfWithFolders: boolean;
  readonly collapsiblePinnedEnabled: boolean;
  readonly fullCardsInFolders: boolean;
  readonly sortFoldersByLatestCompletion: boolean;
  readonly pinnedShelfExpanded: boolean;
  readonly needsYouShelfExpanded: boolean;
  readonly failedShelfExpanded: boolean;
  readonly completedShelfExpanded: boolean;
  readonly workingShelfExpanded: boolean;
}

export const DEFAULT_NOT_SO_BORING_PREFERENCES: NotSoBoringPreferences = {
  enabled: false,
  needsYouShelfEnabled: true,
  failedShelfEnabled: true,
  completedShelfEnabled: true,
  keepWorkingShelfWithFolders: true,
  collapsiblePinnedEnabled: true,
  fullCardsInFolders: true,
  sortFoldersByLatestCompletion: true,
  pinnedShelfExpanded: true,
  needsYouShelfExpanded: true,
  failedShelfExpanded: true,
  completedShelfExpanded: true,
  workingShelfExpanded: true,
};

export const EXPANDED_KEY_BY_SHELF = {
  pinned: "pinnedShelfExpanded",
  needsYou: "needsYouShelfExpanded",
  failed: "failedShelfExpanded",
  completed: "completedShelfExpanded",
  working: "workingShelfExpanded",
} as const satisfies Record<NotSoBoringShelfKind, keyof NotSoBoringPreferences>;

export function isNotSoBoringShelfExpanded(
  preferences: NotSoBoringPreferences,
  kind: NotSoBoringShelfKind,
): boolean {
  return preferences[EXPANDED_KEY_BY_SHELF[kind]];
}
