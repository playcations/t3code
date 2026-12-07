import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";

import { whenProtectedDataAvailable } from "../../../lib/protectedData";
import {
  DEFAULT_NOT_SO_BORING_PREFERENCES,
  EXPANDED_KEY_BY_SHELF,
  isNotSoBoringShelfExpanded,
  NOT_SO_BORING_SHELF_KINDS,
  type NotSoBoringPreferences,
  type NotSoBoringShelfKind,
} from "./types";

export {
  DEFAULT_NOT_SO_BORING_PREFERENCES,
  isNotSoBoringShelfExpanded,
  NOT_SO_BORING_SHELF_KINDS,
  type NotSoBoringPreferences,
  type NotSoBoringShelfKind,
};

const STORAGE_KEY = "t3code.fork.not-so-boring-sidebar.v1";

export interface NotSoBoringPreferencesSnapshot {
  readonly loaded: boolean;
  readonly preferences: NotSoBoringPreferences;
}

function sanitizePreferences(raw: unknown): NotSoBoringPreferences {
  if (typeof raw !== "object" || raw === null) return DEFAULT_NOT_SO_BORING_PREFERENCES;
  const record = raw as Record<string, unknown>;
  const featureKeys = [
    "needsYouShelfEnabled",
    "failedShelfEnabled",
    "completedShelfEnabled",
    "keepWorkingShelfWithFolders",
    "collapsiblePinnedEnabled",
    "fullCardsInFolders",
    "sortFoldersByLatestCompletion",
  ] as const;
  const hasExplicitEnabled = typeof record.enabled === "boolean";
  const anyLegacyFeatureEnabled = featureKeys.some((key) => record[key] === true);
  if (!hasExplicitEnabled && !anyLegacyFeatureEnabled) {
    return DEFAULT_NOT_SO_BORING_PREFERENCES;
  }
  const readBool = (key: keyof NotSoBoringPreferences): boolean =>
    typeof record[key] === "boolean" ? record[key] : DEFAULT_NOT_SO_BORING_PREFERENCES[key];
  return {
    enabled: hasExplicitEnabled ? (record.enabled as boolean) : anyLegacyFeatureEnabled,
    needsYouShelfEnabled: readBool("needsYouShelfEnabled"),
    failedShelfEnabled: readBool("failedShelfEnabled"),
    completedShelfEnabled: readBool("completedShelfEnabled"),
    keepWorkingShelfWithFolders: readBool("keepWorkingShelfWithFolders"),
    collapsiblePinnedEnabled: readBool("collapsiblePinnedEnabled"),
    fullCardsInFolders: readBool("fullCardsInFolders"),
    sortFoldersByLatestCompletion: readBool("sortFoldersByLatestCompletion"),
    pinnedShelfExpanded: readBool("pinnedShelfExpanded"),
    needsYouShelfExpanded: readBool("needsYouShelfExpanded"),
    failedShelfExpanded: readBool("failedShelfExpanded"),
    completedShelfExpanded: readBool("completedShelfExpanded"),
    workingShelfExpanded: readBool("workingShelfExpanded"),
  };
}

let snapshot: NotSoBoringPreferencesSnapshot = {
  loaded: false,
  preferences: DEFAULT_NOT_SO_BORING_PREFERENCES,
};
let loadStarted = false;
let pendingUserPatch: Partial<NotSoBoringPreferences> = {};
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function ensureLoaded() {
  if (loadStarted) return;
  loadStarted = true;
  void (async () => {
    let loaded = DEFAULT_NOT_SO_BORING_PREFERENCES;
    try {
      await whenProtectedDataAvailable();
      const raw = await SecureStore.getItemAsync(STORAGE_KEY);
      if (raw !== null) {
        loaded = sanitizePreferences(JSON.parse(raw));
      }
    } catch {
      loaded = DEFAULT_NOT_SO_BORING_PREFERENCES;
    }
    const merged: NotSoBoringPreferences = { ...loaded, ...pendingUserPatch };
    pendingUserPatch = {};
    snapshot = { loaded: true, preferences: merged };
    emit();
  })();
}

function subscribe(listener: () => void): () => void {
  ensureLoaded();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): NotSoBoringPreferencesSnapshot {
  return snapshot;
}

export function updateNotSoBoringPreferences(patch: Partial<NotSoBoringPreferences>): void {
  if (!snapshot.loaded) {
    pendingUserPatch = { ...pendingUserPatch, ...patch };
  }
  const next: NotSoBoringPreferences = { ...snapshot.preferences, ...patch };
  snapshot = { ...snapshot, preferences: next };
  emit();
  void SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
}

export function toggleNotSoBoringShelf(kind: NotSoBoringShelfKind): void {
  const key = EXPANDED_KEY_BY_SHELF[kind];
  updateNotSoBoringPreferences({ [key]: !snapshot.preferences[key] });
}

export function useNotSoBoringPreferences() {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    loaded: current.loaded,
    preferences: current.preferences,
    update: updateNotSoBoringPreferences,
    toggleShelf: toggleNotSoBoringShelf,
  };
}

export function __resetNotSoBoringPreferencesForTest(
  overrides?: Partial<NotSoBoringPreferencesSnapshot>,
): void {
  loadStarted = overrides?.loaded ?? false;
  pendingUserPatch = {};
  snapshot = {
    loaded: overrides?.loaded ?? false,
    preferences: overrides?.preferences ?? DEFAULT_NOT_SO_BORING_PREFERENCES,
  };
  emit();
}
