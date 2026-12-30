import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { SquarePen } from "@t3tools/client-runtime/thread-group-editor";
import { View } from "react-native";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import { unsentComposerDraftKeysAtom } from "../../../state/use-composer-drafts";
import { LucideIcon } from "../../fork-update/LucideIcon";

/**
 * Web's mark on a thread whose composer holds unsent text: a pen before the title and an amber
 * tint. The open thread shows neither.
 */
export function useUnsentDraftMark(
  row: {
    readonly thread: EnvironmentThreadShell;
    readonly selected?: boolean;
    readonly preview?: boolean;
  },
  lineHeight: number,
) {
  const key = scopedThreadKey(row.thread.environmentId, row.thread.id);
  const hasDraft = useAtomValue(unsentComposerDraftKeysAtom, (keys) => keys.includes(key));
  if (!hasDraft || row.selected || row.preview) return null;
  return {
    pen: (
      <View className="justify-center" style={{ minHeight: lineHeight }}>
        <LucideIcon icon={SquarePen} size={12} colorClassName="accent-warning-foreground" />
      </View>
    ),
    tint: <View pointerEvents="none" className="absolute inset-0 bg-amber-500/4" />,
  };
}
