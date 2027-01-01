import { useAtomSet } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect, useState } from "react";

import { scopedThreadKey } from "../../lib/scopedEntities";
import { useEnvironmentShellReadiness } from "../../state/shell";
import { nextThreadViewState, type ThreadViewState } from "./threadViewInterruption";

/** How long a thread shows, synced and in the foreground, after a resume or sync before it counts as read. */
const THREAD_READ_DWELL_MS = 2_000;

/**
 * Whether the thread can count as viewed. A synced open counts at once; after a resume or sync a
 * finished run may land unseen, so the view counts only once the thread has shown, synced, in the
 * foreground and uncovered, for a moment. Backing out sooner keeps it unread.
 */
export function useSettledThreadView(
  ref: ScopedThreadRef | null,
  active: boolean,
  focused: boolean,
): Atom.Atom<boolean> {
  const synchronizing =
    useEnvironmentShellReadiness(ref?.environmentId ?? null).status === "synchronizing";
  const key = ref === null ? null : scopedThreadKey(ref.environmentId, ref.threadId);
  const visible = active && !synchronizing && key !== null;
  const [opened, setOpened] = useState<ThreadViewState | null>(null);
  const next = nextThreadViewState(opened, key, visible);
  if (next !== opened) setOpened(next);
  const interrupted = next?.interrupted ?? false;
  const [readyAtom] = useState(() => Atom.make(false));
  const setReady = useAtomSet(readyAtom);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gate the mounted visit tracker without counting a resume as another open
  useEffect(() => {
    setReady(visible && !interrupted);
    if (!visible || !focused || !interrupted) return;
    const timer = setTimeout(() => setReady(true), THREAD_READ_DWELL_MS);
    return () => clearTimeout(timer);
  }, [visible, focused, interrupted, setReady]);
  return readyAtom;
}
