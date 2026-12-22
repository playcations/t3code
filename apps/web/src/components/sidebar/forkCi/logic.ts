import {
  EnvironmentId,
  type RepositoryIdentity,
  repositoryGroupingKeyOf,
  type SourceControlDiscoveryResult,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";

/** The fork whose nightly CI this tracks; only a server signed in to GitHub as its owner sees it. */
const FORK_OWNER = "playcations";
const FORK_REPOSITORY = `${FORK_OWNER}/t3code`;
/** The fork's remote in the owner's checkout; the fix worktree starts from its main. */
export const FORK_BASE_REF = `${FORK_OWNER}/main`;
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

export function forkCiFixPrompt(issue: ForkCiIssue): string {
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
