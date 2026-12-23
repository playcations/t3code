import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { withUniwind } from "uniwind";

import { SymbolView } from "../../components/ui/AppSymbol";

const ThemedSvg = withUniwind(Svg);
const RING_RADIUS = 14;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** Web's `DesktopUpdateStatusIcon` for the app bar: same states, scaled from 16px icons to 24. */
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
            colorClassName="accent-header-foreground"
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
        <HeaderSymbol name="tray.and.arrow.down" />
      </View>
    );
  }
  if (props.downloaded) {
    return (
      <View>
        <HeaderSymbol name="arrow.clockwise" />
        <View className="absolute -bottom-1.5 -right-1.5 size-4 items-center justify-center rounded-full bg-header-foreground">
          <SymbolView
            name="checkmark"
            size={12}
            tintColorClassName="accent-header"
            type="monochrome"
          />
        </View>
      </View>
    );
  }
  return (
    <View>
      <HeaderSymbol name="tray.and.arrow.down" />
      <View className="absolute -right-1 -top-1 size-3 rounded-full border-2 border-header bg-header-foreground" />
    </View>
  );
}

function HeaderSymbol(props: { readonly name: "tray.and.arrow.down" | "arrow.clockwise" }) {
  return (
    <SymbolView
      name={props.name}
      size={24}
      tintColorClassName="accent-header-foreground"
      type="monochrome"
    />
  );
}
