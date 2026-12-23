import { useGT } from "gt-react-native";
import { type ComponentProps, useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { WorkspaceBrandTitle } from "../layout/workspace/WorkspaceBrandTitle";
import { ForkCiFixButton } from "./ForkCiFixButton.android";
import { installForkUpdate, readForkUpdate, subscribeForkUpdate } from "./store";

/** The Chats title with the fork's CI and update buttons at its end, next to search. */
export function ForkBrandTitle(props: ComponentProps<typeof WorkspaceBrandTitle>) {
  return (
    <View className="flex-1 flex-row items-center">
      <WorkspaceBrandTitle {...props} />
      <ForkCiFixButton />
      <ForkUpdateButton />
    </View>
  );
}

function ForkUpdateButton() {
  const gt = useGT();
  const { update, percent } = useSyncExternalStore(subscribeForkUpdate, readForkUpdate);
  if (update === null) return null;
  const downloading = percent !== null;
  return (
    <Pressable
      accessibilityLabel={
        downloading ? gt`Downloading ${{ percent }}%` : gt`Update to ${{ version: update.version }}`
      }
      accessibilityRole="button"
      accessibilityState={{ busy: downloading, disabled: downloading }}
      android_ripple={{ borderless: true, radius: 20 }}
      disabled={downloading}
      onPress={() => void installForkUpdate()}
      className="h-12 w-12 items-center justify-center"
    >
      {downloading ? (
        <AppText
          textRole="label"
          allowFontScaling={false}
          numberOfLines={1}
          className="text-primary-text"
        >
          {`${percent}%`}
        </AppText>
      ) : (
        <SymbolView
          name="arrow.down.circle"
          size={24}
          tintColorClassName="accent-primary-text"
          type="monochrome"
        />
      )}
    </Pressable>
  );
}
