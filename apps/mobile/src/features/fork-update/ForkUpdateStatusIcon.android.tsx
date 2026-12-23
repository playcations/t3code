import { Check, Download, RotateCw } from "@t3tools/client-runtime/thread-group-editor";
import { View } from "react-native";
import { Circle } from "react-native-svg";

import { LucideIcon, ThemedSvg } from "./LucideIcon.android";

const ICON_COLOR = "accent-header-foreground";
const RING_RADIUS = 14;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** Web's `DesktopUpdateStatusIcon` for the app bar: same icons and states, scaled from 16px icons to 24. */
export function ForkUpdateStatusIcon(props: {
  /** 0-100 while downloading, otherwise null. */
  readonly percent: number | null;
  readonly downloaded: boolean;
}) {
  if (props.percent !== null) {
    return (
      <View className="size-12 items-center justify-center">
        {/* react-native-svg misplaces a rotated drawing, so a wrapping View starts the ring at the top. */}
        <View className="absolute" style={{ transform: [{ rotate: "-90deg" }] }}>
          <ThemedSvg
            width={48}
            height={48}
            viewBox="0 0 32 32"
            fill="none"
            colorClassName={ICON_COLOR}
          >
            <Circle
              cx={16}
              cy={16}
              r={RING_RADIUS}
              stroke="currentColor"
              strokeOpacity={0.22}
              strokeWidth={1.5}
            />
            <Circle
              cx={16}
              cy={16}
              r={RING_RADIUS}
              stroke="currentColor"
              strokeDasharray={[RING_LENGTH, RING_LENGTH]}
              strokeDashoffset={RING_LENGTH * (1 - props.percent / 100)}
              strokeLinecap="round"
              strokeWidth={1.5}
            />
          </ThemedSvg>
        </View>
        <LucideIcon icon={Download} size={24} colorClassName={ICON_COLOR} />
      </View>
    );
  }
  if (props.downloaded) {
    return (
      <View>
        <LucideIcon icon={RotateCw} size={24} colorClassName={ICON_COLOR} trimStart={15} />
        <View className="absolute -bottom-1.5 -right-1.5 size-[15px] items-center justify-center rounded-full bg-header-foreground">
          <LucideIcon icon={Check} size={12} colorClassName="accent-header" strokeWidth={3} />
        </View>
      </View>
    );
  }
  return (
    <View>
      <LucideIcon icon={Download} size={24} colorClassName={ICON_COLOR} />
      <View className="absolute -right-1.5 -top-1.5 size-[15px] rounded-full border-[3px] border-header bg-header-foreground" />
    </View>
  );
}
