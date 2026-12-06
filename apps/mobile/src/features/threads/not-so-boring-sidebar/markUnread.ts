import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

/** Marking unread rewinds the visit to before the last finished run, so it needs one already seen. */
export function threadCanMarkUnread(
  thread: Pick<EnvironmentThreadShell, "latestRun" | "lastVisitedAt">,
): boolean {
  return (
    thread.lastVisitedAt !== undefined &&
    thread.latestRun?.completedAt != null &&
    !hasUnseenCompletion(thread)
  );
}
