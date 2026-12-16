import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";

const STORAGE_KEY = "t3code:fork:not-so-boring-sidebar";

const flag = (value: boolean) =>
  Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(value)));

// The master switch starts off; every part starts on, so turning it on gives the whole layout.
const NotSoBoringPreferencesSchema = Schema.Struct({
  enabled: flag(false),
  collapsiblePinnedEnabled: flag(true),
  needsYouShelfEnabled: flag(true),
  failedShelfEnabled: flag(true),
  completedShelfEnabled: flag(true),
  keepWorkingShelfWithFolders: flag(true),
  fullCardsInFolders: flag(true),
  sortFoldersByLatestCompletion: flag(true),
  pinnedShelfExpanded: flag(true),
  needsYouShelfExpanded: flag(true),
  failedShelfExpanded: flag(true),
  completedShelfExpanded: flag(true),
  workingShelfExpanded: flag(true),
});

export type NotSoBoringPreferences = typeof NotSoBoringPreferencesSchema.Type;

export const DEFAULT_NOT_SO_BORING_PREFERENCES: NotSoBoringPreferences = Schema.decodeSync(
  NotSoBoringPreferencesSchema,
)({});

const PREFERENCE_KEYS = Object.keys(DEFAULT_NOT_SO_BORING_PREFERENCES) as ReadonlyArray<
  keyof NotSoBoringPreferences
>;

let snapshot = DEFAULT_NOT_SO_BORING_PREFERENCES;

// Storage decodes to a new object on every read; keep one per stored value so renders stay memoized.
function readPreferences(): NotSoBoringPreferences {
  const next = readLocalStorageValue(
    STORAGE_KEY,
    DEFAULT_NOT_SO_BORING_PREFERENCES,
    NotSoBoringPreferencesSchema,
  );
  if (PREFERENCE_KEYS.some((key) => next[key] !== snapshot[key])) snapshot = next;
  return snapshot;
}

const subscribe = (onChange: () => void) => subscribeLocalStorageKey(STORAGE_KEY, onChange);

export function useNotSoBoringPreferences(): NotSoBoringPreferences {
  return useSyncExternalStore(subscribe, readPreferences, readPreferences);
}

export function updateNotSoBoringPreferences(patch: Partial<NotSoBoringPreferences>): void {
  writeLocalStorageValue(
    STORAGE_KEY,
    (current) => ({ ...current, ...patch }),
    DEFAULT_NOT_SO_BORING_PREFERENCES,
    NotSoBoringPreferencesSchema,
  );
}
