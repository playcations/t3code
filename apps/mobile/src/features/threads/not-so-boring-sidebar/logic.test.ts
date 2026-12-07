import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ThreadListV2ProjectFolders } from "@t3tools/client-runtime/state/thread-list";
import { EnvironmentId, ProjectId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => ({ View: () => null }));

import { scopedThreadKey } from "../../../lib/scopedEntities";
import { makeThreadShellFixture } from "../../../test-fixtures";
import { insertThreadListShelfSpacer } from "../thread-list-shelf-anchor";
import {
  buildThreadListV2Items,
  buildThreadListV2ListItems,
  type ThreadListV2ThreadListItem,
} from "../threadListV2";
import {
  buildNotSoBoringSectionThreadItems,
  createNotSoBoringInboxHold,
  enhanceThreadListWithNotSoBoring,
  orderProjectFoldersByLatestCompletion,
  partitionNotSoBoringThreads,
} from "./logic";
import { threadCanMarkUnread } from "./markUnread";
import { DEFAULT_NOT_SO_BORING_PREFERENCES, type NotSoBoringPreferences } from "./types";

const environmentId = EnvironmentId.make("environment-1");
const projectA = ProjectId.make("project-a");
const projectB = ProjectId.make("project-b");
const NOW = "2026-12-06T12:00:00.000Z";
const EMPTY_ENVS: ReadonlySet<EnvironmentId> = new Set();
const EMPTY_KEYS: ReadonlySet<string> = new Set();

function makeThread(
  input: Partial<EnvironmentThreadShell> & Pick<EnvironmentThreadShell, "id" | "title">,
): EnvironmentThreadShell {
  return makeThreadShellFixture({
    environmentId,
    projectId: projectA,
    ...input,
  });
}

function makeFolders(): ThreadListV2ProjectFolders {
  return {
    groups: [
      {
        key: "group-a",
        memberProjectRefs: [{ environmentId, projectId: projectA }],
        keepEmpty: false,
      },
      {
        key: "group-b",
        memberProjectRefs: [{ environmentId, projectId: projectB }],
        keepEmpty: false,
      },
    ],
    collapsedKeys: new Set(),
    showAllKeys: new Set(),
  };
}

function runPipeline(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly preferences: Partial<NotSoBoringPreferences>;
  readonly boringSidebarEnabled: boolean;
  readonly searchQuery?: string;
  readonly selectedThreadKey?: string | null;
  readonly resolveInboxHold?: ReturnType<typeof createNotSoBoringInboxHold>;
}) {
  const preferences: NotSoBoringPreferences = {
    ...DEFAULT_NOT_SO_BORING_PREFERENCES,
    ...input.preferences,
  };
  const searchQuery = input.searchQuery ?? "";
  const selectedThreadKey = input.selectedThreadKey ?? null;
  const partitioned = partitionNotSoBoringThreads({
    threads: input.threads,
    environmentId: null,
    projectRefs: null,
    searchQuery,
    settlementEnvironmentIds: new Set([environmentId]),
    snoozeEnvironmentIds: new Set([environmentId]),
    queuedThreadKeys: EMPTY_KEYS,
    now: NOW,
    boringSidebarEnabled: input.boringSidebarEnabled,
    preferences,
    selectedThreadKey,
    ...(input.resolveInboxHold ? { resolveInboxHold: input.resolveInboxHold } : {}),
  });
  const rawFolders = input.boringSidebarEnabled ? makeFolders() : null;
  const projectFolders =
    preferences.enabled &&
    input.boringSidebarEnabled &&
    preferences.sortFoldersByLatestCompletion &&
    searchQuery.trim().length === 0
      ? orderProjectFoldersByLatestCompletion({
          projectFolders: rawFolders,
          folderActiveThreads: partitioned.folderActiveThreads,
        })
      : rawFolders;
  const layout = buildThreadListV2Items({
    threads: partitioned.remainingThreads,
    environmentId: null,
    projectRefs: null,
    searchQuery,
    settlementEnvironmentIds: new Set([environmentId]),
    snoozeEnvironmentIds: new Set([environmentId]),
    now: NOW,
    projectFolders,
    selectedThreadKey,
    snoozedShelfExpanded: false,
    settledShelfExpanded: false,
  });
  const upstreamItems = buildThreadListV2ListItems({
    items: layout.items,
    pendingTasks: [],
    projectFolders: layout.projectFolders,
    workingCount: layout.workingCount,
    workingShelfExpanded: false,
    workingShelfHeaderIndex: layout.workingShelfHeaderIndex,
    snoozedCount: layout.snoozedCount,
    snoozedShelfExpanded: false,
    snoozedShelfHeaderIndex: layout.snoozedShelfHeaderIndex,
    settledCount: layout.settledCount,
    settledShelfExpanded: false,
    settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
    snoozeLabelNow: NOW,
    snoozeEnvironmentIds: new Set([environmentId]),
    pinReorderEnvironmentIds: EMPTY_ENVS,
    activeReorderEnvironmentIds: EMPTY_ENVS,
    workingShelfEnabled: true,
    queuedThreadKeys: EMPTY_KEYS,
    moveAvailability: new Map(),
    shelfPreferencesLoading: false,
  });
  const sectionItems = buildNotSoBoringSectionThreadItems({
    sections: partitioned.sections,
    preferences,
    selectedThreadKey,
    now: NOW,
  });
  const builtSectionRows = buildThreadListV2ListItems({
    items: sectionItems,
    pendingTasks: [],
    snoozeLabelNow: NOW,
    snoozeEnvironmentIds: new Set([environmentId]),
    pinReorderEnvironmentIds: EMPTY_ENVS,
    activeReorderEnvironmentIds: EMPTY_ENVS,
    workingShelfEnabled: true,
    queuedThreadKeys: EMPTY_KEYS,
    moveAvailability: new Map(),
    shelfPreferencesLoading: false,
  });
  const builtSectionRowsByKey = new Map<string, ThreadListV2ThreadListItem>();
  for (const item of builtSectionRows) {
    if (item.type === "v2-thread") {
      builtSectionRowsByKey.set(
        scopedThreadKey(item.item.thread.environmentId, item.item.thread.id),
        item,
      );
    }
  }
  const items = enhanceThreadListWithNotSoBoring({
    upstreamItems,
    sections: partitioned.sections,
    builtSectionRowsByKey,
    preferences,
    loaded: true,
    boringSidebarEnabled: input.boringSidebarEnabled,
    searching: searchQuery.trim().length > 0,
    selectedThreadKey,
  });
  return { partitioned, upstreamItems, items };
}

describe("not-so-boring-sidebar overlay", () => {
  it("leaves upstream Boring sidebar untouched while the master toggle is off, even though sub-toggles default on", () => {
    const active = makeThread({ id: ThreadId.make("t-1"), title: "Alpha" });
    const result = runPipeline({
      threads: [active],
      preferences: {},
      boringSidebarEnabled: true,
    });
    expect(DEFAULT_NOT_SO_BORING_PREFERENCES.enabled).toBe(false);
    expect(DEFAULT_NOT_SO_BORING_PREFERENCES.needsYouShelfEnabled).toBe(true);
    expect(DEFAULT_NOT_SO_BORING_PREFERENCES.failedShelfEnabled).toBe(true);
    expect(DEFAULT_NOT_SO_BORING_PREFERENCES.completedShelfEnabled).toBe(true);
    expect(DEFAULT_NOT_SO_BORING_PREFERENCES.keepWorkingShelfWithFolders).toBe(true);
    expect(DEFAULT_NOT_SO_BORING_PREFERENCES.collapsiblePinnedEnabled).toBe(true);
    expect(DEFAULT_NOT_SO_BORING_PREFERENCES.fullCardsInFolders).toBe(true);
    expect(result.items).toBe(result.upstreamItems);
    expect(result.items.map((item) => item.type)).toEqual(["v2-project-folder", "v2-thread"]);
  });

  it("layers triage and Working shelves above project folders while anchoring only lower shelves", () => {
    const pinned = makeThread({
      id: ThreadId.make("t-pinned"),
      title: "Pinned",
      pinnedAt: "2026-12-06T10:00:00.000Z",
    });
    const needsYou = makeThread({
      id: ThreadId.make("t-needs"),
      title: "Needs approval",
      projectId: projectA,
      hasPendingApprovals: true,
    });
    const failed = makeThread({
      id: ThreadId.make("t-failed"),
      title: "Errored",
      projectId: projectA,
      runtime: {
        status: "failed",
        activeRunId: null,
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "Codex",
        lastError: "boom",
        updatedAt: NOW,
      },
      latestRun: {
        runId: RunId.make("r-fail"),
        status: "failed",
        requestedAt: "2026-12-06T10:00:00.000Z",
        startedAt: "2026-12-06T10:00:00.000Z",
        completedAt: "2026-12-06T11:00:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-06T09:00:00.000Z",
    });
    const completed = makeThread({
      id: ThreadId.make("t-done"),
      title: "Finished",
      projectId: projectA,
      latestRun: {
        runId: RunId.make("r-done"),
        status: "completed",
        requestedAt: "2026-12-06T10:00:00.000Z",
        startedAt: "2026-12-06T10:00:00.000Z",
        completedAt: "2026-12-06T11:30:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-06T09:00:00.000Z",
    });
    const working = makeThread({
      id: ThreadId.make("t-work"),
      title: "Building",
      projectId: projectB,
      runtime: {
        status: "running",
        activeRunId: RunId.make("r-work"),
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "Codex",
        lastError: null,
        updatedAt: NOW,
      },
      latestRun: {
        runId: RunId.make("r-work"),
        status: "running",
        requestedAt: "2026-12-06T11:50:00.000Z",
        startedAt: "2026-12-06T11:50:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
    });
    const folderThread = makeThread({
      id: ThreadId.make("t-folder"),
      title: "Quiet chat",
      projectId: projectB,
    });
    const settled = makeThread({
      id: ThreadId.make("t-settled"),
      title: "Done old",
      projectId: projectB,
      settledAt: "2026-12-05T00:00:00.000Z",
      settledOverride: "settled",
    });

    const result = runPipeline({
      threads: [pinned, needsYou, failed, completed, working, folderThread, settled],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
    });

    // Project A had only claimed triage threads, so its folder is omitted automatically.
    const withSpacer = insertThreadListShelfSpacer(result.items);
    expect(withSpacer.map((item) => item.key)).toEqual([
      "fork-nsb-shelf:pinned",
      `v2-thread:${environmentId}:t-pinned`,
      "fork-nsb-shelf:needsYou",
      `v2-thread:${environmentId}:t-needs`,
      "fork-nsb-shelf:failed",
      `v2-thread:${environmentId}:t-failed`,
      "fork-nsb-shelf:completed",
      `v2-thread:${environmentId}:t-done`,
      "fork-nsb-shelf:working",
      `v2-thread:${environmentId}:t-work`,
      "v2-project-folder:group-b",
      `v2-thread:${environmentId}:t-folder`,
      "v2-shelf-spacer",
      "v2-settled-shelf",
    ]);
  });

  it("keeps the currently selected thread visible when its triage or pinned shelf is collapsed", () => {
    const pinnedA = makeThread({
      id: ThreadId.make("t-p1"),
      title: "Pinned 1",
      pinnedAt: "2026-12-06T10:00:00.000Z",
    });
    const pinnedB = makeThread({
      id: ThreadId.make("t-p2"),
      title: "Pinned 2",
      pinnedAt: "2026-12-06T09:00:00.000Z",
    });
    const result = runPipeline({
      threads: [pinnedA, pinnedB],
      preferences: {
        enabled: true,
        pinnedShelfExpanded: false,
      },
      boringSidebarEnabled: true,
      selectedThreadKey: `${environmentId}:t-p2`,
    });

    expect(result.items.map((item) => item.key)).toEqual([
      "fork-nsb-shelf:pinned",
      `v2-thread:${environmentId}:t-p2`,
    ]);
  });

  it("holds an opened completed thread in Completed until another thread is selected", () => {
    const hold = createNotSoBoringInboxHold();
    const unreadCompleted = makeThread({
      id: ThreadId.make("t-done"),
      title: "Finished",
      latestRun: {
        runId: RunId.make("r-1"),
        status: "completed",
        requestedAt: "2026-12-06T10:00:00.000Z",
        startedAt: "2026-12-06T10:00:00.000Z",
        completedAt: "2026-12-06T11:00:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-06T09:00:00.000Z",
    });
    const readCompleted = {
      ...unreadCompleted,
      lastVisitedAt: "2026-12-06T11:05:00.000Z",
    };

    const first = runPipeline({
      threads: [unreadCompleted],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
      selectedThreadKey: `${environmentId}:t-done`,
      resolveInboxHold: hold,
    });
    expect(first.partitioned.sections.map((section) => section.kind)).toEqual(["completed"]);

    const stillOpen = runPipeline({
      threads: [readCompleted],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
      selectedThreadKey: `${environmentId}:t-done`,
      resolveInboxHold: hold,
    });
    expect(stillOpen.partitioned.sections.map((section) => section.kind)).toEqual(["completed"]);

    const movedAway = runPipeline({
      threads: [readCompleted],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
      selectedThreadKey: null,
      resolveInboxHold: hold,
    });
    expect(movedAway.partitioned.sections).toEqual([]);
  });

  it("switches folder rows to full cards by default when enabled, and lets users disable it", () => {
    const folderThread = makeThread({ id: ThreadId.make("t-1"), title: "Alpha" });
    const compact = runPipeline({
      threads: [folderThread],
      preferences: { enabled: true, fullCardsInFolders: false },
      boringSidebarEnabled: true,
    });
    const fullCards = runPipeline({
      threads: [folderThread],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
    });

    const compactRow = compact.items.find((item) => item.type === "v2-thread");
    const fullRow = fullCards.items.find((item) => item.type === "v2-thread");
    expect(compactRow?.type === "v2-thread" ? compactRow.item.variant : null).toBe("folder");
    expect(fullRow?.type === "v2-thread" ? fullRow.item.variant : null).toBe("card");
  });

  it("bypasses triage claiming while searching so upstream search sees every thread", () => {
    const needsYou = makeThread({
      id: ThreadId.make("t-needs"),
      title: "Searchable approval",
      hasPendingApprovals: true,
    });
    const result = runPipeline({
      threads: [needsYou],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
      searchQuery: "Searchable",
    });

    expect(result.partitioned.sections).toEqual([]);
    expect(result.partitioned.remainingThreads).toEqual([needsYou]);
    expect(result.items.map((item) => item.key)).toEqual([`v2-thread:${environmentId}:t-needs`]);
  });

  it("sorts project folders and their threads by latest completed agent in each folder, ignoring Working and Completed shelves", () => {
    const projectAThread = makeThread({
      id: ThreadId.make("t-a-done"),
      title: "Project A older completion",
      projectId: projectA,
      latestUserMessageAt: "2026-12-06T11:55:00.000Z",
      latestRun: {
        runId: RunId.make("r-a"),
        status: "completed",
        requestedAt: "2026-12-06T10:00:00.000Z",
        startedAt: "2026-12-06T10:00:00.000Z",
        completedAt: "2026-12-06T11:00:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-06T11:05:00.000Z",
    });
    const projectBOlder = makeThread({
      id: ThreadId.make("t-b-older"),
      title: "Project B older",
      projectId: projectB,
      latestUserMessageAt: "2026-12-06T10:40:00.000Z",
      latestRun: {
        runId: RunId.make("r-b-old"),
        status: "completed",
        requestedAt: "2026-12-06T10:40:00.000Z",
        startedAt: "2026-12-06T10:40:00.000Z",
        completedAt: "2026-12-06T10:45:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-06T10:50:00.000Z",
    });
    const projectBUnreadCompleted = makeThread({
      id: ThreadId.make("t-b-new"),
      title: "Project B newer completion",
      projectId: projectB,
      latestUserMessageAt: "2026-12-06T10:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-b-new"),
        status: "completed",
        requestedAt: "2026-12-06T10:00:00.000Z",
        startedAt: "2026-12-06T10:00:00.000Z",
        completedAt: "2026-12-06T11:30:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-06T10:10:00.000Z",
    });
    const projectBWorking = makeThread({
      id: ThreadId.make("t-b-work"),
      title: "Project B running",
      projectId: projectB,
      runtime: {
        status: "running",
        activeRunId: RunId.make("r-b-work"),
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "Codex",
        lastError: null,
        updatedAt: NOW,
      },
      latestRun: {
        runId: RunId.make("r-b-work"),
        status: "running",
        requestedAt: "2026-12-06T11:50:00.000Z",
        startedAt: "2026-12-06T11:50:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
    });

    // While Project B's new completion is separated in the Completed shelf (and its other thread is in Working),
    // Project A's folder stays above Project B's folder.
    const separated = runPipeline({
      threads: [projectAThread, projectBOlder, projectBUnreadCompleted, projectBWorking],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
    });
    expect(separated.items.map((item) => item.key)).toEqual([
      "fork-nsb-shelf:completed",
      `v2-thread:${environmentId}:t-b-new`,
      "fork-nsb-shelf:working",
      `v2-thread:${environmentId}:t-b-work`,
      "v2-project-folder:group-a",
      `v2-thread:${environmentId}:t-a-done`,
      "v2-project-folder:group-b",
      `v2-thread:${environmentId}:t-b-older`,
    ]);

    // Once that completed thread lives in Project B's folder (e.g. after reading it, or with Completed shelf off),
    // Project B bubbles above Project A (still underneath the Working shelf) and sorts its newer completion first.
    const inFolder = runPipeline({
      threads: [
        projectAThread,
        projectBOlder,
        { ...projectBUnreadCompleted, lastVisitedAt: "2026-12-06T11:35:00.000Z" },
        projectBWorking,
      ],
      preferences: { enabled: true },
      boringSidebarEnabled: true,
    });
    expect(inFolder.items.map((item) => item.key)).toEqual([
      "fork-nsb-shelf:working",
      `v2-thread:${environmentId}:t-b-work`,
      "v2-project-folder:group-b",
      `v2-thread:${environmentId}:t-b-new`,
      `v2-thread:${environmentId}:t-b-older`,
      "v2-project-folder:group-a",
      `v2-thread:${environmentId}:t-a-done`,
    ]);

    // Disabling sortFoldersByLatestCompletion restores upstream's original folder order.
    const upstreamOrder = runPipeline({
      threads: [
        projectAThread,
        projectBOlder,
        { ...projectBUnreadCompleted, lastVisitedAt: "2026-12-06T11:35:00.000Z" },
      ],
      preferences: { enabled: true, sortFoldersByLatestCompletion: false },
      boringSidebarEnabled: true,
    });
    expect(
      upstreamOrder.items
        .filter((item) => item.type === "v2-project-folder")
        .map((item) => item.key),
    ).toEqual(["v2-project-folder:group-a", "v2-project-folder:group-b"]);
  });

  it("checks whether a thread can be marked unread", () => {
    const seen = makeThread({
      id: ThreadId.make("t-seen"),
      title: "Seen",
      latestRun: {
        runId: RunId.make("r-1"),
        status: "completed",
        requestedAt: "2026-12-06T10:00:00.000Z",
        startedAt: "2026-12-06T10:00:00.000Z",
        completedAt: "2026-12-06T11:00:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-06T11:05:00.000Z",
    });
    const unread = { ...seen, lastVisitedAt: "2026-12-06T10:30:00.000Z" };
    expect(threadCanMarkUnread(seen)).toBe(true);
    expect(threadCanMarkUnread(unread)).toBe(false);
  });
});
