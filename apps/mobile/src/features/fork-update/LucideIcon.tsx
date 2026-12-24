import type { Download } from "@t3tools/client-runtime/thread-group-editor";
import Svg, { Circle, Path } from "react-native-svg";
import { withUniwind } from "uniwind";

export const ThemedSvg = withUniwind(Svg);

/** Draws the same Lucide icon web and desktop show, from the same package. */
export function LucideIcon(props: {
  readonly icon: typeof Download;
  readonly size: number;
  readonly colorClassName: string;
  readonly strokeWidth?: number;
  /** Units skipped at the start of the icon's first path. */
  readonly trimStart?: number;
}) {
  return (
    <ThemedSvg
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth ?? 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      colorClassName={props.colorClassName}
      accessible={false}
    >
      {props.icon.map(([tag, attrs], index) =>
        tag === "circle" ? (
          <Circle key="circle" cx={attrs.cx} cy={attrs.cy} r={attrs.r} />
        ) : (
          <Path
            key={String(attrs.d)}
            d={String(attrs.d)}
            {...(index === 0 && props.trimStart
              ? { strokeDasharray: [100, 100], strokeDashoffset: -props.trimStart }
              : undefined)}
          />
        ),
      )}
    </ThemedSvg>
  );
}
