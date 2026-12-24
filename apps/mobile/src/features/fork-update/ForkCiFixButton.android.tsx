import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  findFixThread,
  findForkProject,
  type ForkCiIssue,
  forkCiFixTurn,
  forkCiIssueAtom,
  isForkOwner,
} from "@t3tools/client-runtime/operations";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { CircleX } from "@t3tools/client-runtime/thread-group-editor";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pressable } from "react-native";

import * as Dialog from "../../components/ui/Dialog";
import { isAppActive, subscribeAppActive } from "../../lib/appState";
import {
  buildModelOptions,
  resolveDefaultableModelSelection,
  resolveNewTaskModelSelection,
} from "../../lib/modelOptions";
import { uuidv4 } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentServerConfig, useProjects } from "../../state/entities";
import { connectedEnvironmentIdsAtom } from "../../state/presentation";
import { useEnvironmentQuery } from "../../state/query";
import { sourceControlEnvironment } from "../../state/sourceControl";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useStickyComposerModelSelection } from "../../state/use-composer-drafts";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { waitForThreadShell } from "../threads/threadForkNavigation";
import { LucideIcon } from "./LucideIcon.android";

const ISSUE_REFRESH_MS = 10 * 60_000;

/**
 * A red X while the fork's nightly CI is failing, for a phone connected to a machine signed in to
 * GitHub as the fork owner. Tapping it opens the fix thread, or starts one.
 */
export function ForkCiFixButton() {
  const connected = useAtomValue(connectedEnvironmentIdsAtom);
  const project = findForkProject(
    useProjects().filter((candidate) => connected.includes(candidate.environmentId)),
  );
  const discovery = useEnvironmentQuery(
    project === null
      ? null
      : sourceControlEnvironment.discovery({ environmentId: project.environmentId, input: {} }),
  );
  return project !== null && isForkOwner(discovery.data) ? (
    <OwnerFixButton project={project} />
  ) : null;
}

function OwnerFixButton({ project }: { readonly project: EnvironmentProject }) {
  const gt = useGT();
  const m = useMessages();
  const issueQuery = useEnvironmentQuery(forkCiIssueAtom);
  const config = useEnvironmentServerConfig(project.environmentId);
  const sticky = useStickyComposerModelSelection();
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const selectDetail = useSelectWorkspaceDetail();
  const [starting, setStarting] = useState(false);
  const checkedAtRef = useRef(0);

  const refreshIfDue = useEffectEvent(() => {
    if (!isAppActive() || Date.now() - checkedAtRef.current < ISSUE_REFRESH_MS) return;
    checkedAtRef.current = Date.now();
    issueQuery.refresh();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows app state and a timer to refetch the issue from GitHub
  useEffect(() => {
    checkedAtRef.current = Date.now();
    const stopActive = subscribeAppActive(refreshIfDue);
    const timer = setInterval(refreshIfDue, ISSUE_REFRESH_MS);
    return () => {
      stopActive();
      clearInterval(timer);
    };
  }, []);

  const issue = issueQuery.data;
  if (issue === null) return null;

  const startFix = async (failure: ForkCiIssue) => {
    const usable = (selection: Parameters<typeof resolveDefaultableModelSelection>[1]) =>
      resolveDefaultableModelSelection(config, selection, project.id);
    const settings =
      config && resolveProjectSettings(config.settings, project.id, project).settings;
    const modelSelection =
      config &&
      settings &&
      resolveNewThreadModelSelection({
        defaultSelection: resolveNewTaskModelSelection({
          draftSelection: null,
          projectDefaultSelection: usable(settings.defaultModelSelection),
          stickySelection: usable(sticky),
          modelOptions: buildModelOptions(config, null, undefined, project.id),
        }),
        fallbackSelection: config.settings.fallbackModelSelection ?? null,
        providers: config.providers,
        settings: config.settings,
        projectId: project.id,
        now: Date.now(),
      }).selection;
    if (!settings || !modelSelection) throw new Error(gt`No model is available on this machine.`);
    const threadId = ThreadId.make(uuidv4());
    const result = await startTurn({
      environmentId: project.environmentId,
      input: forkCiFixTurn({
        issue: failure,
        project,
        threadId,
        messageId: uuidv4(),
        createdAt: new Date().toISOString(),
        modelSelection,
        runtimeMode: settings.defaultRuntimeMode,
      }),
    });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    const ref = scopeThreadRef(project.environmentId, threadId);
    await waitForThreadShell(ref);
    return ref;
  };

  const openFixThread = async () => {
    // Read on tap: another device may have started the fix.
    const existing = findFixThread(
      appAtomRegistry.get(environmentThreadShells.threadShellsAtom),
      issue,
    );
    const { environmentId, threadId } = existing
      ? scopeThreadRef(existing.environmentId, existing.id)
      : await startFix(issue);
    selectDetail({ name: "Thread", params: { environmentId, threadId } });
  };

  const handlePress = () => {
    setStarting(true);
    void openFixThread()
      .catch((error: unknown) => {
        Dialog.alert(
          gt`Could not start the fix thread`,
          errorDisplayMessage(error, m) ?? String(error),
        );
      })
      .then(() => setStarting(false));
  };

  return (
    <Pressable
      accessibilityLabel={gt`Fork CI is failing. Open the fix thread`}
      accessibilityRole="button"
      accessibilityState={{ busy: starting, disabled: starting }}
      android_ripple={{ borderless: true, radius: 20 }}
      disabled={starting}
      onPress={handlePress}
      className="h-12 w-12 items-center justify-center"
      style={{ opacity: starting ? 0.5 : 1 }}
    >
      <LucideIcon icon={CircleX} size={24} colorClassName="accent-danger-foreground" />
    </Pressable>
  );
}
