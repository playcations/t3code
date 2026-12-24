import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../../../test-fixtures";
import {
  claimNotSoBoringShelves,
  createNotSoBoringInboxHold,
  orderFoldersByLatestCompletion,
  sortThreadsByLatestCompletion,
} from "./logic";
import { DEFAULT_NOT_SO_BORING_PREFERENCES } from "./preferences";

const environmentId = EnvironmentId.make("environment-test");
const preferences = { ...DEFAULT_NOT_SO_BORING_PREFERENCES, enabled: true };
const keyOf = (thread: EnvironmentThreadShell) => `${thread.environmentId}:${thread.id}`;

function finished(
  id: string,
  completedAt: string,
  overrides: Parameters<typeof makeThreadFixture>[0] = {},
) {
  return makeThreadFixture({
    id: ThreadId.make(id),
    latestRun: {
      runId: RunId.make(`run-${id}`),
      status: "completed",
      requestedAt: "2026-12-16T09:00:00.000Z",
      startedAt: "2026-12-16T09:00:00.000Z",
      completedAt,
      assistantMessageId: null,
    },
    lastVisitedAt: "2026-12-16T08:00:00.000Z",
    runtime: {
      status: "completed",
      activeRunId: null,
      providerInstanceId: ProviderInstanceId.make("codex"),
      providerName: "Codex",
      lastError: null,
      updatedAt: completedAt,
    },
    ...overrides,
  });
}

function claim(
  activeThreads: readonly EnvironmentThreadShell[],
  options: {
    readonly routeThreadKey?: string | null;
    readonly working?: ReadonlySet<string>;
    readonly holdInbox?: ReturnType<typeof createNotSoBoringInboxHold>;
  } = {},
) {
  return claimNotSoBoringShelves({
    activeThreads,
    preferences,
    routeThreadKey: options.routeThreadKey ?? null,
    threadKey: keyOf,
    isWorking: (thread) => options.working?.has(keyOf(thread)) ?? false,
    inboxReturnAt: () => undefined,
    holdInbox: options.holdInbox ?? createNotSoBoringInboxHold(),
  });
}

describe("not-so-boring sidebar", () => {
  it("moves threads that need attention, failed, finished unread or run onto shelves", () => {
    const needsYou = makeThreadFixture({ id: ThreadId.make("needs"), hasPendingApprovals: true });
    const failed = finished("failed", "2026-12-16T10:00:00.000Z", {
      runtime: {
        status: "failed",
        activeRunId: null,
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "Codex",
        lastError: "boom",
        updatedAt: "2026-12-16T10:00:00.000Z",
      },
    });
    const completed = finished("completed", "2026-12-16T10:30:00.000Z");
    const read = finished("read", "2026-12-16T07:00:00.000Z");
    const working = makeThreadFixture({ id: ThreadId.make("working") });
    const groupedWorking = makeThreadFixture({
      id: ThreadId.make("grouped"),
      group: { id: "group", name: "Group" },
    });

    const result = claim([read, working, groupedWorking, completed, failed, needsYou], {
      working: new Set([keyOf(working), keyOf(groupedWorking)]),
    });

    expect(
      result.shelves.map((shelf) => [shelf.kind, shelf.threads.map((thread) => thread.id)]),
    ).toEqual([
      ["needsYou", ["needs"]],
      ["failed", ["failed"]],
      ["completed", ["completed"]],
      ["working", ["working"]],
    ]);
    expect(result.folderThreads.map((thread) => thread.id)).toEqual(["read", "grouped"]);
  });

  it("keeps the open thread on its shelf after opening marks it read", () => {
    const unread = finished("done", "2026-12-16T10:30:00.000Z");
    const holdInbox = createNotSoBoringInboxHold();
    const route = keyOf(unread);

    expect(claim([unread], { routeThreadKey: route, holdInbox }).shelves[0]?.kind).toBe(
      "completed",
    );
    const visited = { ...unread, lastVisitedAt: "2026-12-16T11:00:00.000Z" };
    expect(claim([visited], { routeThreadKey: route, holdInbox }).shelves[0]?.kind).toBe(
      "completed",
    );
    expect(claim([visited], { routeThreadKey: null, holdInbox }).shelves).toEqual([]);
  });

  it("orders folders by their latest finished thread, pinned first and archived last", () => {
    const folder = (projectId: string, flags: { pinned?: boolean; archived?: boolean } = {}) => ({
      id: projectId,
      memberProjectRefs: [{ environmentId, projectId: ProjectId.make(projectId) }],
      pinned: flags.pinned ?? false,
      archived: flags.archived ?? false,
    });
    const groups = [
      folder("archived", { archived: true }),
      folder("quiet"),
      folder("older"),
      folder("pinned", { pinned: true }),
      folder("newest"),
    ];
    const folderThreads = [
      finished("a", "2026-12-16T12:00:00.000Z", { projectId: ProjectId.make("archived") }),
      finished("b", "2026-12-16T09:00:00.000Z", { projectId: ProjectId.make("older") }),
      finished("c", "2026-12-16T11:00:00.000Z", { projectId: ProjectId.make("newest") }),
    ];

    expect(orderFoldersByLatestCompletion(groups, folderThreads).map((group) => group.id)).toEqual([
      "pinned",
      "newest",
      "older",
      "quiet",
      "archived",
    ]);
    expect(sortThreadsByLatestCompletion(folderThreads).map((thread) => thread.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });
});
