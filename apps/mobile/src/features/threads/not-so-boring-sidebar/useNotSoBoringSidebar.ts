import type { HomeProjectScope } from "@t3tools/client-runtime/state/home-project-scopes";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { createInboxReturnTracker } from "@t3tools/client-runtime/state/thread-inbox";
import type { ThreadListV2ProjectFolders } from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { foldSearchQuery } from "@t3tools/shared/paletteSearch";
import { useMessages } from "gt-react-native";
import { useMemo, useState, useSyncExternalStore } from "react";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import {
  buildThreadListV2ListItems,
  threadListV2LayoutTime,
  type ThreadListV2ListItem,
  type ThreadListV2ThreadListItem,
} from "../threadListV2";
import {
  buildNotSoBoringSectionThreadItems,
  createNotSoBoringInboxHold,
  enhanceThreadListWithNotSoBoring,
  orderProjectFoldersByLatestCompletion,
  partitionNotSoBoringThreads,
  type NotSoBoringListItem,
} from "./logic";
import { useNotSoBoringPreferences } from "./preferences";

const EMPTY_ENV_IDS: ReadonlySet<EnvironmentId> = new Set();
const EMPTY_MOVE_AVAILABILITY = new Map();
const notSoBoringInboxReturns = createInboxReturnTracker();

function observeNotSoBoringInbox(
  threads: Parameters<typeof notSoBoringInboxReturns.observe>[0],
  _expiredGraceVersion: number,
) {
  return notSoBoringInboxReturns.observe(threads);
}

export function useNotSoBoringSidebar(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
  }> | null;
  readonly searchQuery: string;
  readonly settlementEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly snoozeEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly queuedThreadKeys: ReadonlySet<string>;
  readonly now: string;
  readonly boringSidebarEnabled: boolean;
  readonly projectFolders?: ThreadListV2ProjectFolders | null;
  readonly folderScopeByKey?: ReadonlyMap<string, HomeProjectScope>;
  readonly selectedThreadKey: string | null;
}) {
  const messages = useMessages();
  const { loaded, preferences, toggleShelf } = useNotSoBoringPreferences();
  const [resolveInboxHold] = useState(createNotSoBoringInboxHold);
  const searching = foldSearchQuery(input.searchQuery).length > 0;
  const anyClaimEnabled =
    preferences.enabled &&
    !searching &&
    (preferences.needsYouShelfEnabled ||
      preferences.failedShelfEnabled ||
      preferences.completedShelfEnabled ||
      (input.boringSidebarEnabled &&
        (preferences.keepWorkingShelfWithFolders || preferences.sortFoldersByLatestCompletion)));

  const layoutTime = useMemo(
    () =>
      anyClaimEnabled
        ? threadListV2LayoutTime({
            threads: input.threads,
            now: input.now,
            searchQuery: input.searchQuery,
          })
        : input.now,
    [anyClaimEnabled, input.threads, input.now, input.searchQuery],
  );
  const inboxVersion = useSyncExternalStore(
    notSoBoringInboxReturns.subscribe,
    notSoBoringInboxReturns.getSnapshot,
  );
  const inbox = useMemo(
    () => observeNotSoBoringInbox(anyClaimEnabled ? input.threads : null, inboxVersion),
    [anyClaimEnabled, input.threads, inboxVersion],
  );

  const partitioned = useMemo(
    () =>
      partitionNotSoBoringThreads({
        threads: input.threads,
        environmentId: input.environmentId,
        projectRefs: input.projectRefs,
        searchQuery: input.searchQuery,
        settlementEnvironmentIds: input.settlementEnvironmentIds,
        snoozeEnvironmentIds: input.snoozeEnvironmentIds,
        queuedThreadKeys: input.queuedThreadKeys,
        now: layoutTime,
        boringSidebarEnabled: input.boringSidebarEnabled,
        preferences,
        selectedThreadKey: input.selectedThreadKey,
        isWorking: inbox.isWorking,
        inboxReturnAt: inbox.returnedAt,
        resolveInboxHold,
      }),
    [
      input.threads,
      input.environmentId,
      input.projectRefs,
      input.searchQuery,
      input.settlementEnvironmentIds,
      input.snoozeEnvironmentIds,
      input.queuedThreadKeys,
      layoutTime,
      input.boringSidebarEnabled,
      preferences,
      input.selectedThreadKey,
      inbox,
      resolveInboxHold,
    ],
  );

  const snoozeLabelMinute = `${input.now.slice(0, 16)}:00.000Z`;
  const builtSectionRowsByKey = useMemo(() => {
    const map = new Map<string, ThreadListV2ThreadListItem>();
    if (partitioned.sections.length === 0) return map;
    const sectionItems = buildNotSoBoringSectionThreadItems({
      sections: partitioned.sections,
      preferences,
      selectedThreadKey: input.selectedThreadKey,
      now: layoutTime,
    });
    if (sectionItems.length === 0) return map;
    const built = buildThreadListV2ListItems({
      items: sectionItems,
      pendingTasks: [],
      snoozeLabelNow: snoozeLabelMinute,
      snoozeEnvironmentIds: input.snoozeEnvironmentIds,
      pinReorderEnvironmentIds: EMPTY_ENV_IDS,
      activeReorderEnvironmentIds: EMPTY_ENV_IDS,
      workingShelfEnabled: true,
      queuedThreadKeys: input.queuedThreadKeys,
      moveAvailability: EMPTY_MOVE_AVAILABILITY,
      shelfPreferencesLoading: !loaded,
      resolve: messages,
    });
    for (const item of built) {
      if (item.type === "v2-thread") {
        map.set(scopedThreadKey(item.item.thread.environmentId, item.item.thread.id), item);
      }
    }
    return map;
  }, [
    partitioned.sections,
    preferences,
    input.selectedThreadKey,
    layoutTime,
    snoozeLabelMinute,
    input.snoozeEnvironmentIds,
    input.queuedThreadKeys,
    loaded,
    messages,
  ]);

  const sortFoldersEnabled =
    preferences.enabled &&
    !searching &&
    input.boringSidebarEnabled &&
    preferences.sortFoldersByLatestCompletion;
  const projectFolders = useMemo(
    () =>
      sortFoldersEnabled
        ? orderProjectFoldersByLatestCompletion({
            projectFolders: input.projectFolders ?? null,
            folderActiveThreads: partitioned.folderActiveThreads,
            ...(input.folderScopeByKey ? { folderScopeByKey: input.folderScopeByKey } : {}),
          })
        : (input.projectFolders ?? null),
    [
      sortFoldersEnabled,
      input.projectFolders,
      partitioned.folderActiveThreads,
      input.folderScopeByKey,
    ],
  );

  const enhanceListItems = (
    upstreamItems: ReadonlyArray<ThreadListV2ListItem>,
  ): ReadonlyArray<ThreadListV2ListItem | NotSoBoringListItem> =>
    enhanceThreadListWithNotSoBoring({
      upstreamItems,
      sections: partitioned.sections,
      builtSectionRowsByKey,
      preferences,
      loaded,
      boringSidebarEnabled: input.boringSidebarEnabled,
      searching,
      selectedThreadKey: input.selectedThreadKey,
    });

  return {
    remainingThreads: partitioned.remainingThreads,
    projectFolders,
    enhanceListItems,
    toggleShelf,
    preferences,
  };
}
