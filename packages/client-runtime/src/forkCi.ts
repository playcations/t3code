import { EnvironmentId, MessageId, type ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type RepositoryIdentity, repositoryGroupingKeyOf } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  DEFAULT_PROVIDER_INTERACTION_MODE,
  type RuntimeMode,
} from "@t3tools/contracts/providerPolicy";
import type { SourceControlDiscoveryResult } from "@t3tools/contracts/sourceControl";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";

/** The fork whose nightly CI this tracks; only a server signed in to GitHub as its owner sees it. */
const FORK_OWNER = "playcations";
const FORK_REPOSITORY = `${FORK_OWNER}/t3code`;
/** The fork's remote in the owner's checkout; the fix worktree starts from its main. */
const FORK_BASE_REF = `${FORK_OWNER}/main`;
const T3CODE_REPOSITORY_KEYS = new Set([
  "github.com/pingdotgg/t3code",
  `github.com/${FORK_REPOSITORY}`,
]);

const ForkCiIssue = Schema.Struct({
  number: Schema.Number,
  html_url: Schema.String,
  pull_request: Schema.optional(Schema.Unknown),
});
export type ForkCiIssue = typeof ForkCiIssue.Type;

// The fork workflow's report job keeps this issue open, assigned to the owner, until a run passes.
const OPEN_SYNC_ISSUES_URL = `https://api.github.com/repos/${FORK_REPOSITORY}/issues?labels=nightly-sync&state=open&per_page=10`;

export const forkCiIssueAtom = Atom.make(
  HttpClient.get(OPEN_SYNC_ISSUES_URL, {
    headers: { Accept: "application/vnd.github+json" },
  }).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Array(ForkCiIssue))),
    Effect.map((issues) => issues.find((issue) => issue.pull_request === undefined) ?? null),
    // GitHub's CORS preflight rejects the trace headers a traced request carries.
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
    Effect.provide(FetchHttpClient.layer),
  ),
).pipe(Atom.withLabel("fork-ci-issue"));

export function isForkOwner(discovery: SourceControlDiscoveryResult | null): boolean {
  return (
    discovery?.sourceControlProviders.some(
      (provider) =>
        provider.kind === "github" && Option.getOrNull(provider.auth.account) === FORK_OWNER,
    ) ?? false
  );
}

/** The most recently active T3 Code checkout, where a fix thread starts. */
export function findForkProject<
  P extends {
    readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
    readonly updatedAt: string;
  },
>(projects: ReadonlyArray<P>): P | null {
  let found: P | null = null;
  for (const project of projects) {
    const identity = project.repositoryIdentity;
    if (!identity || !T3CODE_REPOSITORY_KEYS.has(repositoryGroupingKeyOf(identity))) continue;
    if (found === null || project.updatedAt > found.updatedAt) found = project;
  }
  return found;
}

/**
 * The issue stays open across failed retries, and each one rewrites it, so one thread per issue:
 * another click opens the thread already working on it.
 */
export const ForkCiFixThread = Schema.NullOr(
  Schema.Struct({
    issue: Schema.Number,
    environmentId: EnvironmentId,
    threadId: ThreadId,
  }),
);
export type ForkCiFixThread = typeof ForkCiFixThread.Type;

export function rememberedFixThread(saved: ForkCiFixThread, issue: ForkCiIssue): ForkCiFixThread {
  return saved !== null && saved.issue === issue.number ? saved : null;
}

function forkCiFixPrompt(issue: ForkCiIssue): string {
  return [
    `The fork's nightly CI is failing. Tracking issue: ${issue.html_url}`,
    "",
    "Fix it so the next Fork Android Preview run on the fork's main passes:",
    `1. This worktree is a fresh branch for this fix. Run \`git fetch ${FORK_OWNER}\` and \`git reset --hard ${FORK_BASE_REF}\` first, so you start from the fork's current main.`,
    `2. Read the issue (\`gh issue view ${issue.number} -R ${FORK_REPOSITORY}\`) and the failed run it links (\`gh run view <run id> -R ${FORK_REPOSITORY} --log-failed\`). Read .github/FORK_ANDROID.md before changing anything: it explains how the fork follows published upstream nightlies and how to resolve a sync conflict.`,
    "3. Make the smallest fix that keeps every fork feature working. Never drop a fork feature to get past a conflict.",
    "4. Verify the way CI does: `vp run check:changed <nightly commit from .github/fork-nightly.json>`, plus the narrower test for what failed.",
    '5. Commit the fix with a conventional message, then follow "After fixing a failed sync" in .github/FORK_ANDROID.md before pushing.',
    `6. Push everything at once with \`git push ${FORK_OWNER} HEAD:main\` (fetch and rebase first if main moved). Reply with the new workflow run link. The issue closes itself when a run passes.`,
  ].join("\n");
}

const fixThreadTitle = (issue: ForkCiIssue) => `Fix fork nightly CI (#${issue.number})`;

/** The fix thread for this issue, whichever device started it. */
export function findFixThread<
  T extends { readonly title: string; readonly archivedAt: string | null },
>(threads: ReadonlyArray<T>, issue: ForkCiIssue): T | undefined {
  const title = fixThreadTitle(issue);
  return threads.find((thread) => thread.archivedAt === null && thread.title === title);
}

/** The first turn of a fix thread, in a new worktree from the fork's main. */
export function forkCiFixTurn(input: {
  readonly issue: ForkCiIssue;
  readonly project: { readonly id: ProjectId; readonly workspaceRoot: string };
  readonly threadId: ThreadId;
  readonly messageId: string;
  readonly createdAt: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
}) {
  const settings = {
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
  };
  return {
    threadId: input.threadId,
    message: {
      messageId: MessageId.make(input.messageId),
      role: "user" as const,
      text: forkCiFixPrompt(input.issue),
      attachments: [],
    },
    ...settings,
    bootstrap: {
      createThread: {
        projectId: input.project.id,
        title: fixThreadTitle(input.issue),
        ...settings,
        branch: null,
        worktreePath: null,
        createdAt: input.createdAt,
      },
      prepareWorktree: {
        projectCwd: input.project.workspaceRoot,
        baseBranch: FORK_BASE_REF,
        requireWorktree: true,
      },
      runSetupScript: true,
    },
    createdAt: input.createdAt,
  };
}
