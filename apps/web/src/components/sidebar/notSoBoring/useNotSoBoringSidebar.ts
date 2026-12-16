import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { createInboxReturnTracker } from "@t3tools/client-runtime/state/thread-inbox";
import { useState, useSyncExternalStore } from "react";

import {
  claimNotSoBoringShelves,
  createNotSoBoringInboxHold,
  orderFoldersByLatestCompletion,
  SHELF_EXPANDED_KEY,
  sortThreadsByLatestCompletion,
  type NotSoBoringFolderGroup,
  type NotSoBoringShelfKind,
} from "./logic";
import { useNotSoBoringPreferences, type NotSoBoringPreferences } from "./preferences";

// Upstream's tracker only runs with its Working shelf, which project folders turn off.
const notSoBoringInbox = createInboxReturnTracker();

const threadKeyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

export interface NotSoBoringListedShelf<T> {
  readonly kind: NotSoBoringShelfKind;
  readonly count: number;
  readonly expanded: boolean;
  /** Every thread while open; closed, only the open thread so the user can see where they are. */
  readonly threads: readonly T[];
}

interface NotSoBoringSidebarInput<T> {
  readonly foldersShown: boolean;
  readonly visibleThreads: readonly T[];
  readonly pinnedThreads: readonly T[];
  readonly activeThreads: readonly T[];
  readonly draggableThreadKeys: ReadonlySet<string>;
  readonly routeThreadKey: string | null;
}

/**
 * The not-so-boring layout on top of the boring sidebar's project folders: a collapsible Pinned
 * section, then Needs you, Failed, Completed and Working shelves, then the folders.
 */
export function useNotSoBoringSidebar<T extends EnvironmentThreadShell>(
  input: NotSoBoringSidebarInput<T>,
) {
  const preferences = useNotSoBoringPreferences();
  const inboxVersion = useSyncExternalStore(
    notSoBoringInbox.subscribe,
    notSoBoringInbox.getSnapshot,
  );
  const [holdInbox] = useState(createNotSoBoringInboxHold);
  return arrangeNotSoBoringSidebar({ ...input, preferences, holdInbox, inboxVersion });
}

function arrangeNotSoBoringSidebar<T extends EnvironmentThreadShell>(
  input: NotSoBoringSidebarInput<T> & {
    readonly preferences: NotSoBoringPreferences;
    readonly holdInbox: ReturnType<typeof createNotSoBoringInboxHold>;
    // The tracker's grace timers end a thread's Working state without a new shell.
    readonly inboxVersion: number;
  },
) {
  const { preferences, routeThreadKey } = input;
  const enabled = preferences.enabled && input.foldersShown;
  const inbox = notSoBoringInbox.observe(enabled ? input.visibleThreads : null);
  if (!enabled) {
    input.holdInbox(null, null);
    return {
      enabled,
      preferences,
      pinnedHeader: null,
      listedPinned: input.pinnedThreads,
      shelves: [] as ReadonlyArray<NotSoBoringListedShelf<T>>,
      folderThreads: input.activeThreads,
      fullCardsInFolders: false,
      orderFolders: <G extends NotSoBoringFolderGroup>(groups: readonly G[]): readonly G[] =>
        groups,
      draggableThreadKeys: input.draggableThreadKeys,
    };
  }
  const listedOnly = (threads: readonly T[], expanded: boolean) =>
    expanded ? threads : threads.filter((thread) => threadKeyOf(thread) === routeThreadKey);
  const collapsiblePinned = preferences.collapsiblePinnedEnabled && input.pinnedThreads.length > 0;
  const claimed = claimNotSoBoringShelves({
    activeThreads: input.activeThreads,
    preferences,
    routeThreadKey,
    threadKey: threadKeyOf,
    isWorking: inbox.isWorking,
    inboxReturnAt: inbox.returnedAt,
    holdInbox: input.holdInbox,
  });
  const sortFolders = preferences.sortFoldersByLatestCompletion;
  const folderThreads = sortFolders
    ? sortThreadsByLatestCompletion(claimed.folderThreads)
    : claimed.folderThreads;
  const shelfKeys = new Set(
    claimed.shelves.flatMap((shelf) => shelf.threads.map((thread) => threadKeyOf(thread))),
  );
  return {
    enabled,
    preferences,
    pinnedHeader: collapsiblePinned
      ? { count: input.pinnedThreads.length, expanded: preferences.pinnedShelfExpanded }
      : null,
    listedPinned: collapsiblePinned
      ? listedOnly(input.pinnedThreads, preferences.pinnedShelfExpanded)
      : input.pinnedThreads,
    shelves: claimed.shelves.map((shelf): NotSoBoringListedShelf<T> => {
      const expanded = preferences[SHELF_EXPANDED_KEY[shelf.kind]];
      return {
        kind: shelf.kind,
        count: shelf.threads.length,
        expanded,
        threads: listedOnly(shelf.threads, expanded),
      };
    }),
    folderThreads,
    fullCardsInFolders: preferences.fullCardsInFolders,
    orderFolders: <G extends NotSoBoringFolderGroup>(groups: readonly G[]): readonly G[] =>
      sortFolders ? orderFoldersByLatestCompletion(groups, folderThreads) : groups,
    // Shelves list threads by status, so their rows stay where they are.
    draggableThreadKeys:
      shelfKeys.size === 0
        ? input.draggableThreadKeys
        : new Set([...input.draggableThreadKeys].filter((key) => !shelfKeys.has(key))),
  };
}
