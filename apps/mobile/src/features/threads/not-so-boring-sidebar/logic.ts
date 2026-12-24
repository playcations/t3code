import type { HomeProjectScope } from "@t3tools/client-runtime/state/home-project-scopes";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { sortInboxThreadsByReturn } from "@t3tools/client-runtime/state/thread-inbox";
import {
  partitionThreadList,
  resolveThreadListWokeAt,
  type ThreadListGroupListItem,
  type ThreadListItem,
  type ThreadListThreadRow,
  type ThreadListProjectFolders,
  type ThreadListRowItem as SharedThreadListRowItem,
} from "@t3tools/client-runtime/state/thread-list";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
  resolveThreadRequest,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { foldSearchQuery } from "@t3tools/shared/paletteSearch";

import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import {
  isNotSoBoringShelfExpanded,
  type NotSoBoringPreferences,
  type NotSoBoringShelfKind,
} from "./types";

type ThreadListRowItem = SharedThreadListRowItem<PendingNewTask>;

export const NOT_SO_BORING_INBOX_KINDS = ["needsYou", "failed", "completed"] as const;
export type NotSoBoringInboxKind = (typeof NOT_SO_BORING_INBOX_KINDS)[number];
export type NotSoBoringInboxFlags = Readonly<Record<NotSoBoringInboxKind, boolean>>;

export interface NotSoBoringShelfListItem {
  readonly type: "fork-nsb-shelf";
  readonly key: string;
  readonly kind: NotSoBoringShelfKind;
  readonly count: number;
  readonly expanded: boolean;
  readonly disabled: boolean;
  readonly showStatusCount?: true;
}

export interface NotSoBoringActiveDividerListItem {
  readonly type: "fork-nsb-active-divider";
  readonly key: "fork-nsb-active-divider";
}

export type NotSoBoringListItem = NotSoBoringShelfListItem | NotSoBoringActiveDividerListItem;

export type NotSoBoringClaimedSectionKind = NotSoBoringInboxKind | "working";

export interface NotSoBoringClaimedSection {
  readonly kind: NotSoBoringClaimedSectionKind;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}

export function isNotSoBoringListItem(value: {
  readonly type: string;
}): value is NotSoBoringListItem {
  return value.type === "fork-nsb-shelf" || value.type === "fork-nsb-active-divider";
}

export function notSoBoringListItemsAreEqual(
  previous: NotSoBoringListItem,
  item: NotSoBoringListItem,
): boolean {
  if (previous.type !== item.type || previous.key !== item.key) return false;
  if (item.type === "fork-nsb-active-divider") return true;
  if (previous.type !== "fork-nsb-shelf") return false;
  return (
    previous.kind === item.kind &&
    previous.count === item.count &&
    previous.expanded === item.expanded &&
    previous.disabled === item.disabled &&
    previous.showStatusCount === item.showStatusCount
  );
}

/**
 * The open thread keeps the inbox section it had when it was selected: opening it marks it
 * read, and it should leave the section when the user moves on, not while they read it.
 */
export function createNotSoBoringInboxHold() {
  let held: { readonly key: string; readonly kind: NotSoBoringInboxKind | null } | null = null;
  return (
    selectedThreadKey: string | null,
    currentKind: NotSoBoringInboxKind | null,
  ): { readonly key: string; readonly kind: NotSoBoringInboxKind } | null => {
    if (selectedThreadKey === null) {
      held = null;
      return null;
    }
    if (held?.key !== selectedThreadKey) held = { key: selectedThreadKey, kind: currentKind };
    else if (held.kind === null && currentKind !== null) held = { ...held, kind: currentKind };
    return held.kind === null ? null : { key: held.key, kind: held.kind };
  };
}

/** The inbox section a thread belongs in by its own state, before any open-thread hold. */
export function resolveNotSoBoringInboxKind(
  thread: EnvironmentThreadShell,
  enabled: NotSoBoringInboxFlags,
): NotSoBoringInboxKind | null {
  if (enabled.needsYou && resolveThreadRequest(thread) !== null) return "needsYou";
  if (!hasUnseenCompletion(thread)) return null;
  const status = resolveThreadListStatus(thread);
  if (enabled.failed && (status === "failed" || status === "limited")) return "failed";
  if (enabled.completed && status === "ready") return "completed";
  return null;
}

export function resolveThreadCompletedTimestamp(
  thread: Pick<EnvironmentThreadShell, "latestRun">,
): number | null {
  const completedAt = thread.latestRun?.completedAt;
  if (!completedAt) return null;
  const status = thread.latestRun?.status;
  if (status === "interrupted" || status === "cancelled") return null;
  const ms = Date.parse(completedAt);
  return Number.isFinite(ms) ? ms : null;
}

export function orderProjectFoldersByLatestCompletion(input: {
  readonly projectFolders: ThreadListProjectFolders | null;
  readonly folderActiveThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly folderScopeByKey?: ReadonlyMap<string, HomeProjectScope>;
}): ThreadListProjectFolders | null {
  const { projectFolders } = input;
  if (projectFolders === null || projectFolders.groups.length < 2) return projectFolders;
  const folderKeyByProject = new Map<string, string>();
  for (const group of projectFolders.groups) {
    for (const ref of group.memberProjectRefs) {
      folderKeyByProject.set(scopedProjectKey(ref.environmentId, ref.projectId), group.key);
    }
  }
  const latestCompletedByFolder = new Map<string, number>();
  for (const thread of input.folderActiveThreads) {
    const completedMs = resolveThreadCompletedTimestamp(thread);
    if (completedMs === null) continue;
    const folderKey = folderKeyByProject.get(
      scopedProjectKey(thread.environmentId, thread.projectId),
    );
    if (folderKey === undefined) continue;
    const current = latestCompletedByFolder.get(folderKey);
    if (current === undefined || completedMs > current) {
      latestCompletedByFolder.set(folderKey, completedMs);
    }
  }
  const ranked = projectFolders.groups.map((group, index) => ({
    group,
    index,
    archived: input.folderScopeByKey?.get(group.key)?.archived === true ? 1 : 0,
    completedMs: latestCompletedByFolder.get(group.key) ?? Number.NEGATIVE_INFINITY,
  }));
  ranked.sort(
    (left, right) =>
      left.archived - right.archived ||
      right.completedMs - left.completedMs ||
      left.index - right.index,
  );
  if (ranked.every((entry, index) => entry.index === index)) return projectFolders;
  return {
    ...projectFolders,
    groups: ranked.map((entry) => entry.group),
  };
}

export function partitionNotSoBoringThreads(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
  }> | null;
  readonly searchQuery: string;
  readonly queuedThreadKeys: ReadonlySet<string>;
  readonly now: string;
  readonly boringSidebarEnabled: boolean;
  readonly preferences: NotSoBoringPreferences;
  readonly selectedThreadKey: string | null;
  readonly isWorking?: (thread: EnvironmentThreadShell) => boolean;
  readonly inboxReturnAt?: (thread: EnvironmentThreadShell) => number | undefined;
  readonly resolveInboxHold?: (
    selectedThreadKey: string | null,
    currentKind: NotSoBoringInboxKind | null,
  ) => { readonly key: string; readonly kind: NotSoBoringInboxKind } | null;
}): {
  readonly remainingThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly folderActiveThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly sections: ReadonlyArray<NotSoBoringClaimedSection>;
} {
  const searching = foldSearchQuery(input.searchQuery).length > 0;
  if (!input.preferences.enabled) {
    input.resolveInboxHold?.(input.selectedThreadKey, null);
    return { remainingThreads: input.threads, folderActiveThreads: [], sections: [] };
  }
  const inboxFlags: NotSoBoringInboxFlags = {
    needsYou: input.preferences.needsYouShelfEnabled,
    failed: input.preferences.failedShelfEnabled,
    completed: input.preferences.completedShelfEnabled,
  };
  const anyInboxEnabled = inboxFlags.needsYou || inboxFlags.failed || inboxFlags.completed;
  const claimWorking = input.boringSidebarEnabled && input.preferences.keepWorkingShelfWithFolders;
  const sortFolders = input.boringSidebarEnabled && input.preferences.sortFoldersByLatestCompletion;

  if (searching || (!anyInboxEnabled && !claimWorking && !sortFolders)) {
    input.resolveInboxHold?.(input.selectedThreadKey, null);
    return { remainingThreads: input.threads, folderActiveThreads: [], sections: [] };
  }

  const scopedProjectKeys = input.projectRefs
    ? new Set(input.projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`))
    : null;
  const partition = partitionThreadList({
    threads: input.threads,
    now: input.now,
    environmentId: input.environmentId,
    scopedProjectKeys,
    queuedThreadKeys: input.queuedThreadKeys.size ? input.queuedThreadKeys : undefined,
    workingShelfEnabled: claimWorking,
    sortActiveBySend: input.boringSidebarEnabled,
    isWorking: input.isWorking,
    inboxReturnAt: input.inboxReturnAt,
  });

  const eligibleThreads = claimWorking
    ? [...partition.activeThreads, ...partition.workingThreads]
    : partition.activeThreads;
  const selectedThread =
    input.selectedThreadKey === null
      ? undefined
      : eligibleThreads.find(
          (thread) => scopedThreadKey(thread.environmentId, thread.id) === input.selectedThreadKey,
        );
  const selectedCurrentKind =
    selectedThread !== undefined && anyInboxEnabled
      ? resolveNotSoBoringInboxKind(selectedThread, inboxFlags)
      : null;
  const held = input.resolveInboxHold?.(input.selectedThreadKey, selectedCurrentKind) ?? null;

  const inboxBuckets: Record<NotSoBoringInboxKind, EnvironmentThreadShell[]> = {
    needsYou: [],
    failed: [],
    completed: [],
  };
  const claimedKeys = new Set<string>();

  if (anyInboxEnabled) {
    for (const thread of eligibleThreads) {
      // Taking one thread would split its group, as upstream's Working shelf avoids too. The row
      // and the group's heading show its status. Project folders list no groups to split.
      if (thread.group && !input.boringSidebarEnabled) continue;
      const key = scopedThreadKey(thread.environmentId, thread.id);
      let kind = resolveNotSoBoringInboxKind(thread, inboxFlags);
      if (kind === null && held !== null && held.key === key && inboxFlags[held.kind]) {
        kind = held.kind;
      }
      if (kind === null) continue;
      inboxBuckets[kind].push(thread);
      claimedKeys.add(key);
    }
  }

  const sections: NotSoBoringClaimedSection[] = [];
  for (const kind of NOT_SO_BORING_INBOX_KINDS) {
    const bucket = inboxBuckets[kind];
    if (bucket.length === 0) continue;
    sections.push({
      kind,
      threads: sortInboxThreadsByReturn(bucket, input.inboxReturnAt),
    });
  }

  if (claimWorking) {
    const workingThreads = partition.workingThreads.filter(
      (thread) => !claimedKeys.has(scopedThreadKey(thread.environmentId, thread.id)),
    );
    if (workingThreads.length > 0) {
      for (const thread of workingThreads) {
        claimedKeys.add(scopedThreadKey(thread.environmentId, thread.id));
      }
      sections.push({ kind: "working", threads: workingThreads });
    }
  }

  const folderActiveThreads =
    claimedKeys.size === 0
      ? partition.activeThreads
      : partition.activeThreads.filter(
          (thread) => !claimedKeys.has(scopedThreadKey(thread.environmentId, thread.id)),
        );

  if (claimedKeys.size === 0) {
    return { remainingThreads: input.threads, folderActiveThreads, sections: [] };
  }

  return {
    remainingThreads: input.threads.filter((thread) => {
      if (claimedKeys.has(scopedThreadKey(thread.environmentId, thread.id))) return false;
      // Upstream hides a moved thread's old copy only while its list holds the new one.
      const { handoff } = thread;
      return !(
        handoff?.state === "departed" &&
        claimedKeys.has(scopedThreadKey(handoff.environmentId, handoff.threadId))
      );
    }),
    folderActiveThreads,
    sections,
  };
}

export function buildNotSoBoringSectionThreadItems(input: {
  readonly sections: ReadonlyArray<NotSoBoringClaimedSection>;
  readonly preferences: NotSoBoringPreferences;
  readonly selectedThreadKey: string | null;
  readonly now: string;
}): ReadonlyArray<ThreadListItem> {
  const items: ThreadListItem[] = [];
  for (const section of input.sections) {
    const expanded = isNotSoBoringShelfExpanded(input.preferences, section.kind);
    for (const thread of section.threads) {
      const key = scopedThreadKey(thread.environmentId, thread.id);
      if (!expanded && key !== input.selectedThreadKey) continue;
      items.push({
        thread,
        variant: "card",
        snoozed: false,
        pinned: false,
        wokeAt: resolveThreadListWokeAt(thread, { now: input.now }),
        isLast: false,
      });
    }
  }
  return items;
}

export function enhanceThreadListWithNotSoBoring(input: {
  readonly upstreamItems: ReadonlyArray<ThreadListRowItem>;
  readonly sections: ReadonlyArray<NotSoBoringClaimedSection>;
  readonly builtSectionRowsByKey: ReadonlyMap<string, ThreadListThreadRow>;
  readonly preferences: NotSoBoringPreferences;
  readonly loaded: boolean;
  readonly boringSidebarEnabled: boolean;
  readonly searching: boolean;
  readonly selectedThreadKey: string | null;
}): ReadonlyArray<ThreadListRowItem | NotSoBoringListItem> {
  if (input.searching || !input.preferences.enabled) return input.upstreamItems;

  const hasPinnedToggle = input.preferences.collapsiblePinnedEnabled;
  const hasFullCards = input.boringSidebarEnabled && input.preferences.fullCardsInFolders;
  const sortFolderRows =
    input.boringSidebarEnabled && input.preferences.sortFoldersByLatestCompletion;
  if (!hasPinnedToggle && input.sections.length === 0 && !hasFullCards && !sortFolderRows) {
    return input.upstreamItems;
  }

  const pending: ThreadListRowItem[] = [];
  const pinned: Array<ThreadListThreadRow | ThreadListGroupListItem> = [];
  // A collapsed group lists only its heading, which still names the threads under it.
  const pinnedKeys = new Set<string>();
  const rest: ThreadListRowItem[] = [];
  for (const item of input.upstreamItems) {
    if (item.type === "list-pending") {
      pending.push(item);
      continue;
    }
    if (item.type === "list-thread") {
      const key = scopedThreadKey(item.item.thread.environmentId, item.item.thread.id);
      // A pinned group brings its unpinned threads along, listed after its heading.
      if (item.item.pinned || pinnedKeys.has(key)) {
        pinned.push(item);
        pinnedKeys.add(key);
        continue;
      }
    }
    if (item.type === "list-group" && item.heading.section === "pinned") {
      pinned.push(item);
      for (const key of item.heading.threadKeys) pinnedKeys.add(key);
      continue;
    }
    rest.push(item);
  }

  const result: Array<ThreadListRowItem | NotSoBoringListItem> = [...pending];
  let emittedTopShelf = false;

  if (hasPinnedToggle && pinned.length > 0) {
    const expanded = input.preferences.pinnedShelfExpanded;
    result.push({
      type: "fork-nsb-shelf",
      key: "fork-nsb-shelf:pinned",
      kind: "pinned",
      count: pinnedKeys.size,
      expanded,
      disabled: !input.loaded,
    });
    emittedTopShelf = true;
    for (const row of pinned) {
      if (expanded) {
        result.push(row);
      } else if (
        row.type === "list-thread" &&
        scopedThreadKey(row.item.thread.environmentId, row.item.thread.id) ===
          input.selectedThreadKey
      ) {
        // The closed section hides the heading, so the open thread lists without its group's rail.
        result.push({ ...row, item: { ...row.item, outline: undefined, groupEnd: false } });
      }
    }
  } else {
    result.push(...pinned);
  }

  for (const section of input.sections) {
    const expanded = isNotSoBoringShelfExpanded(input.preferences, section.kind);
    const showStatusCount =
      input.boringSidebarEnabled && (section.kind === "working" || section.kind === "completed");
    result.push({
      type: "fork-nsb-shelf",
      key: `fork-nsb-shelf:${section.kind}`,
      kind: section.kind,
      count: section.threads.length,
      expanded,
      disabled: !input.loaded,
      ...(showStatusCount ? { showStatusCount: true as const } : {}),
    });
    emittedTopShelf = true;
    for (const thread of section.threads) {
      const key = scopedThreadKey(thread.environmentId, thread.id);
      if (!expanded && key !== input.selectedThreadKey) continue;
      const built = input.builtSectionRowsByKey.get(key);
      if (built) result.push(built);
    }
  }

  const firstRest = rest[0];
  if (
    !input.boringSidebarEnabled &&
    emittedTopShelf &&
    ((firstRest?.type === "list-thread" &&
      !firstRest.item.snoozed &&
      firstRest.item.variant !== "slim") ||
      (firstRest?.type === "list-group" && firstRest.heading.section === "active"))
  ) {
    result.push({
      type: "fork-nsb-active-divider",
      key: "fork-nsb-active-divider",
    });
  }

  for (let index = 0; index < rest.length; index += 1) {
    const item = rest[index]!;
    if (sortFolderRows && item.type === "list-project-folder") {
      result.push(item);
      const folderRows: ThreadListThreadRow[] = [];
      while (index + 1 < rest.length) {
        const next = rest[index + 1];
        if (next?.type !== "list-thread" || next.item.variant !== "folder") break;
        folderRows.push(next);
        index += 1;
      }
      const orderedRows =
        folderRows.length < 2
          ? folderRows
          : folderRows
              .map((row, rowIndex) => ({
                row,
                rowIndex,
                completedMs:
                  resolveThreadCompletedTimestamp(row.item.thread) ?? Number.NEGATIVE_INFINITY,
              }))
              .sort(
                (left, right) =>
                  right.completedMs - left.completedMs || left.rowIndex - right.rowIndex,
              )
              .map((entry) => entry.row);
      for (const row of orderedRows) {
        result.push(hasFullCards ? { ...row, item: { ...row.item, variant: "card" } } : row);
      }
      continue;
    }
    if (hasFullCards && item.type === "list-thread" && item.item.variant === "folder") {
      result.push({
        ...item,
        item: { ...item.item, variant: "card" },
      });
    } else {
      result.push(item);
    }
  }

  return result.map((item, index) => {
    if (item.type !== "list-thread" && item.type !== "list-pending") return item;
    const next = result[index + 1];
    const showTrailingDivider = next?.type === "list-thread" || next?.type === "list-pending";
    return item.showTrailingDivider === showTrailingDivider
      ? item
      : { ...item, showTrailingDivider };
  });
}
