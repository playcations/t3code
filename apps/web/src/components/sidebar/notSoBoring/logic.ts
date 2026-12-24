import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  sortInboxThreadsByReturn,
  sortWorkingThreadsBySend,
} from "@t3tools/client-runtime/state/thread-inbox";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
  resolveThreadRequest,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import type { NotSoBoringPreferences } from "./preferences";

/** Top to bottom, as the sidebar lists them under Pinned. */
const NOT_SO_BORING_SHELF_KINDS = ["needsYou", "failed", "completed", "working"] as const;
export type NotSoBoringShelfKind = (typeof NOT_SO_BORING_SHELF_KINDS)[number];
type NotSoBoringInboxKind = Exclude<NotSoBoringShelfKind, "working">;

export interface NotSoBoringShelf<T> {
  readonly kind: NotSoBoringShelfKind;
  readonly threads: readonly T[];
}

type ThreadKeyOf<T> = (thread: T) => string;

const SHELF_ENABLED_KEY = {
  needsYou: "needsYouShelfEnabled",
  failed: "failedShelfEnabled",
  completed: "completedShelfEnabled",
  working: "keepWorkingShelfWithFolders",
} as const satisfies Record<NotSoBoringShelfKind, keyof NotSoBoringPreferences>;

export const SHELF_EXPANDED_KEY = {
  needsYou: "needsYouShelfExpanded",
  failed: "failedShelfExpanded",
  completed: "completedShelfExpanded",
  working: "workingShelfExpanded",
} as const satisfies Record<NotSoBoringShelfKind, keyof NotSoBoringPreferences>;

/** The inbox shelf a thread belongs on by its own state, before the open thread's hold. */
function resolveNotSoBoringInboxKind(
  thread: EnvironmentThreadShell,
  preferences: NotSoBoringPreferences,
): NotSoBoringInboxKind | null {
  if (preferences.needsYouShelfEnabled && resolveThreadRequest(thread) !== null) return "needsYou";
  if (!hasUnseenCompletion(thread)) return null;
  const status = resolveThreadListStatus(thread);
  if (preferences.failedShelfEnabled && (status === "failed" || status === "limited")) {
    return "failed";
  }
  if (preferences.completedShelfEnabled && status === "ready") return "completed";
  return null;
}

/**
 * The open thread keeps the inbox shelf it had when it was opened: opening it marks it read,
 * and it should leave the shelf when the user moves on, not while they read it.
 */
export function createNotSoBoringInboxHold() {
  let held: { readonly key: string; readonly kind: NotSoBoringInboxKind | null } | null = null;
  return (
    routeThreadKey: string | null,
    currentKind: NotSoBoringInboxKind | null,
  ): { readonly key: string; readonly kind: NotSoBoringInboxKind } | null => {
    if (routeThreadKey === null) {
      held = null;
      return null;
    }
    if (held?.key !== routeThreadKey) held = { key: routeThreadKey, kind: currentKind };
    else if (held.kind === null && currentKind !== null) held = { ...held, kind: currentKind };
    return held.kind === null ? null : { key: held.key, kind: held.kind };
  };
}

/**
 * Moves active threads that need the user, failed, finished unread or are still running onto
 * their own shelves. The rest stay in their project folders.
 */
export function claimNotSoBoringShelves<T extends EnvironmentThreadShell>(input: {
  readonly activeThreads: readonly T[];
  readonly preferences: NotSoBoringPreferences;
  readonly routeThreadKey: string | null;
  readonly threadKey: ThreadKeyOf<T>;
  readonly isWorking: (thread: T) => boolean;
  readonly inboxReturnAt: (thread: T) => number | undefined;
  readonly holdInbox: ReturnType<typeof createNotSoBoringInboxHold>;
}): { readonly shelves: ReadonlyArray<NotSoBoringShelf<T>>; readonly folderThreads: readonly T[] } {
  const { preferences, threadKey } = input;
  const routeThread =
    input.routeThreadKey === null
      ? undefined
      : input.activeThreads.find((thread) => threadKey(thread) === input.routeThreadKey);
  const held = input.holdInbox(
    input.routeThreadKey,
    routeThread === undefined ? null : resolveNotSoBoringInboxKind(routeThread, preferences),
  );
  const buckets: Record<NotSoBoringShelfKind, T[]> = {
    needsYou: [],
    failed: [],
    completed: [],
    working: [],
  };
  const folderThreads: T[] = [];
  for (const thread of input.activeThreads) {
    const inboxKind =
      resolveNotSoBoringInboxKind(thread, preferences) ??
      (held !== null && held.key === threadKey(thread) && preferences[SHELF_ENABLED_KEY[held.kind]]
        ? held.kind
        : null);
    if (inboxKind !== null) buckets[inboxKind].push(thread);
    // A group stays together in its folder while its members work, as upstream's Working does.
    else if (preferences.keepWorkingShelfWithFolders && !thread.group && input.isWorking(thread)) {
      buckets.working.push(thread);
    } else folderThreads.push(thread);
  }
  const shelves = NOT_SO_BORING_SHELF_KINDS.flatMap((kind): Array<NotSoBoringShelf<T>> => {
    const threads = buckets[kind];
    if (threads.length === 0) return [];
    return [
      {
        kind,
        threads:
          kind === "working"
            ? sortWorkingThreadsBySend(threads)
            : sortInboxThreadsByReturn(threads, input.inboxReturnAt),
      },
    ];
  });
  return { shelves, folderThreads: shelves.length === 0 ? input.activeThreads : folderThreads };
}

function resolveThreadCompletedTimestamp(
  thread: Pick<EnvironmentThreadShell, "latestRun">,
): number | null {
  const completedAt = thread.latestRun?.completedAt;
  if (!completedAt) return null;
  const status = thread.latestRun?.status;
  if (status === "interrupted" || status === "cancelled") return null;
  const ms = Date.parse(completedAt);
  return Number.isFinite(ms) ? ms : null;
}

const completedOrLast = (thread: Pick<EnvironmentThreadShell, "latestRun">) =>
  resolveThreadCompletedTimestamp(thread) ?? Number.NEGATIVE_INFINITY;

/** Newest finished run first; threads that never finished keep their order after them. */
export function sortThreadsByLatestCompletion<T extends Pick<EnvironmentThreadShell, "latestRun">>(
  threads: readonly T[],
): readonly T[] {
  return threads
    .map((thread, index) => ({ thread, index, completedMs: completedOrLast(thread) }))
    .toSorted((left, right) => right.completedMs - left.completedMs || left.index - right.index)
    .map((entry) => entry.thread);
}

export interface NotSoBoringFolderGroup {
  readonly memberProjectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: string;
  }>;
  readonly pinned: boolean;
  readonly archived: boolean;
}

/**
 * Pinned projects stay first and archived ones last; between them a folder rises when a
 * thread listed in it finishes. Threads on a shelf don't count.
 */
export function orderFoldersByLatestCompletion<G extends NotSoBoringFolderGroup>(
  groups: readonly G[],
  folderThreads: ReadonlyArray<
    Pick<EnvironmentThreadShell, "environmentId" | "projectId" | "latestRun">
  >,
): readonly G[] {
  if (groups.length < 2) return groups;
  const groupIndexByProject = new Map<string, number>();
  groups.forEach((group, index) => {
    for (const ref of group.memberProjectRefs) {
      groupIndexByProject.set(`${ref.environmentId}:${ref.projectId}`, index);
    }
  });
  const latestByGroup = new Map<number, number>();
  for (const thread of folderThreads) {
    const index = groupIndexByProject.get(`${thread.environmentId}:${thread.projectId}`);
    const completedMs = resolveThreadCompletedTimestamp(thread);
    if (index === undefined || completedMs === null) continue;
    latestByGroup.set(index, Math.max(latestByGroup.get(index) ?? completedMs, completedMs));
  }
  const ranked = groups
    .map((group, index) => ({
      group,
      index,
      band: group.archived ? 2 : group.pinned ? 0 : 1,
      completedMs: latestByGroup.get(index) ?? Number.NEGATIVE_INFINITY,
    }))
    .toSorted(
      (left, right) =>
        left.band - right.band || right.completedMs - left.completedMs || left.index - right.index,
    );
  return ranked.every((entry, index) => entry.index === index)
    ? groups
    : ranked.map((entry) => entry.group);
}
