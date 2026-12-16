import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { CircleXIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useComposerDraftStore } from "../../../composerDraftStore";
import { useLiveRefresh } from "../../../hooks/useLiveRefresh";
import { useLocalStorage } from "../../../hooks/useLocalStorage";
import { newMessageId, newThreadId } from "../../../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../../../providerInstances";
import { useProjects } from "../../../state/entities";
import { readEnvironment, readEnvironmentProviders } from "../../../state/environments";
import { useEnvironmentQuery } from "../../../state/query";
import { sourceControlEnvironment } from "../../../state/sourceControl";
import { threadEnvironment } from "../../../state/threads";
import { useOrchestrationCommand } from "../../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../../threadRoutes";
import { DEFAULT_INTERACTION_MODE } from "../../../types";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../../ui/sidebar";
import { toastManager } from "../../ui/toast";
import {
  FORK_BASE_REF,
  ForkCiFixThread,
  type ForkCiIssue,
  findForkProject,
  forkCiFixPrompt,
  forkCiIssueAtom,
  isForkOwner,
  rememberedFixThread,
} from "./logic";

const FIX_THREAD_KEY = "t3code:fork-ci-fix-thread";
const ISSUE_REFRESH_MS = 10 * 60_000;

/** The model and mode a new thread in the project would start with. */
function newThreadDefaults(project: EnvironmentProject) {
  const settings = readEnvironment(project.environmentId)?.serverConfig?.settings;
  if (!settings) return null;
  const providers = readEnvironmentProviders(project.environmentId) ?? [];
  const projectSettings = resolveProjectSettings(settings, project.id, project).settings;
  const drafts = useComposerDraftStore.getState();
  const sticky =
    drafts.stickyActiveProvider === null
      ? null
      : (drafts.stickyModelSelectionByProvider[drafts.stickyActiveProvider] ?? null);
  const usableSticky = providers.some(
    (provider) => provider.enabled && provider.instanceId === sticky?.instanceId,
  )
    ? sticky
    : null;
  const { selection } = resolveNewThreadModelSelection({
    defaultSelection:
      projectSettings.defaultModelSelection ??
      usableSticky ??
      resolveProjectDefaultProviderModelSelection(providers, settings, project.id),
    fallbackSelection: settings.fallbackModelSelection ?? null,
    providers,
    settings,
    projectId: project.id,
    now: Date.now(),
  });
  return selection === null
    ? null
    : { modelSelection: selection, runtimeMode: projectSettings.defaultRuntimeMode };
}

/**
 * The fork owner's sidebar trades the update button for a red X while the fork's nightly CI is
 * failing; clicking it starts an agent on the fix. Everyone else sees the update button.
 */
export function ForkCiFixButton({ fallback }: { readonly fallback: ReactNode }) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const project = findForkProject(useProjects());
  const discovery = useEnvironmentQuery(
    project === null
      ? null
      : sourceControlEnvironment.discovery({ environmentId: project.environmentId, input: {} }),
  );
  const owner = isForkOwner(discovery.data);
  const issueQuery = useEnvironmentQuery(owner ? forkCiIssueAtom : null);
  useLiveRefresh(owner ? issueQuery.refresh : null, {
    key: "fork-ci-issue",
    intervalMs: ISSUE_REFRESH_MS,
  });
  const [saved, setSaved] = useLocalStorage(FIX_THREAD_KEY, null, ForkCiFixThread);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [starting, setStarting] = useState(false);

  const issue = issueQuery.data;
  if (!owner || project === null || issue === null) return fallback;
  const existing = rememberedFixThread(saved, issue);
  const label = existing
    ? gt`Fork CI is failing. Open the fix thread`
    : gt`Fork CI is failing. Start a fix thread`;

  const startFix = async (target: EnvironmentProject, failure: ForkCiIssue) => {
    const defaults = newThreadDefaults(target);
    if (defaults === null) throw new Error(gt`No model is available on this machine.`);
    const threadId = newThreadId();
    const title = `Fix fork nightly CI (#${failure.number})`;
    const createdAt = new Date().toISOString();
    const result = await startTurn({
      environmentId: target.environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: forkCiFixPrompt(failure),
          attachments: [],
        },
        ...defaults,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: target.id,
            title,
            ...defaults,
            interactionMode: DEFAULT_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
          prepareWorktree: {
            projectCwd: target.workspaceRoot,
            baseBranch: FORK_BASE_REF,
            requireWorktree: true,
          },
          runSetupScript: true,
        },
        createdAt,
      },
    });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    setSaved({
      issue: failure.number,
      environmentId: target.environmentId,
      threadId,
    });
    return scopeThreadRef(target.environmentId, threadId);
  };

  const openFixThread = async () => {
    const threadRef = existing
      ? scopeThreadRef(existing.environmentId, existing.threadId)
      : await startFix(project, issue);
    await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) });
  };

  const handleClick = () => {
    if (starting) return;
    setStarting(true);
    void openFixThread()
      .catch((error: unknown) => {
        toastManager.add({
          type: "error",
          title: gt`Could not start the fix thread`,
          description: thrownErrorMessage(error, m) ?? String(error),
        });
      })
      .then(() => setStarting(false));
  };

  return (
    <SidebarMenuItem
      data-sidebar-update=""
      className="ms-auto shrink-0 [[data-sidebar-update]+&]:ms-0"
    >
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            size="icon"
            type="button"
            aria-label={label}
            aria-disabled={starting || undefined}
            onClick={handleClick}
          />
        }
        label={label}
      >
        <span className="inline-flex text-destructive">
          <CircleXIcon className="size-4" />
        </span>
      </SharedTooltipTrigger>
    </SidebarMenuItem>
  );
}
