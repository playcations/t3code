import type { HomeProjectScope } from "@t3tools/client-runtime/state/home-project-scopes";

import { useThreadList as useUpstreamThreadList } from "../useThreadList";
import { useNotSoBoringSidebar } from "./useNotSoBoringSidebar";

/**
 * Upstream's thread list with the Not-so-boring sections laid over it. The list screens import
 * this in place of upstream's hook, so upstream can rewrite them without conflicting with the fork.
 */
export function useThreadList(
  input: Parameters<typeof useUpstreamThreadList>[0] & {
    readonly folderScopeByKey: ReadonlyMap<string, HomeProjectScope>;
  },
) {
  const { folderScopeByKey, projectFolders = null, ...upstreamInput } = input;
  const notSoBoring = useNotSoBoringSidebar({
    threads: input.threads,
    environmentId: input.environmentId,
    projectRefs: input.projectRefs ?? null,
    searchQuery: input.searchQuery,
    queuedThreadKeys: input.queuedThreadKeys,
    now: input.now,
    boringSidebarEnabled: projectFolders !== null,
    projectFolders,
    folderScopeByKey,
    selectedThreadKey: input.selectedThreadKey,
  });
  const list = useUpstreamThreadList({
    ...upstreamInput,
    threads: notSoBoring.remainingThreads,
    projectFolders: notSoBoring.projectFolders,
  });
  return { ...list, items: notSoBoring.enhanceListItems(list.items) };
}
