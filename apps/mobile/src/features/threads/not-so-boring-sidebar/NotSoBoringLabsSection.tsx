import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { useNotSoBoringPreferences } from "./preferences";

export function NotSoBoringSidebarLabsSection() {
  const gt = useGT();
  const { preferences, update } = useNotSoBoringPreferences();

  return (
    <View className="gap-3">
      <SettingsSection title={gt`Not-so-boring sidebar`}>
        <SettingsSwitchRow
          icon="exclamationmark.circle"
          label={gt`Needs you section`}
          value={preferences.needsYouShelfEnabled}
          onValueChange={(value) => update({ needsYouShelfEnabled: value })}
        />
        <SettingsSwitchRow
          icon="xmark.circle.fill"
          label={gt`Failed section`}
          value={preferences.failedShelfEnabled}
          onValueChange={(value) => update({ failedShelfEnabled: value })}
        />
        <SettingsSwitchRow
          icon="checkmark.circle"
          label={gt`Completed section`}
          value={preferences.completedShelfEnabled}
          onValueChange={(value) => update({ completedShelfEnabled: value })}
        />
        <SettingsSwitchRow
          icon="circle.dashed"
          label={gt`Keep Working shelf with folders`}
          value={preferences.keepWorkingShelfWithFolders}
          onValueChange={(value) => update({ keepWorkingShelfWithFolders: value })}
        />
        <SettingsSwitchRow
          icon="pin"
          label={gt`Collapsible Pinned section`}
          value={preferences.collapsiblePinnedEnabled}
          onValueChange={(value) => update({ collapsiblePinnedEnabled: value })}
        />
        <SettingsSwitchRow
          icon="text.alignleft"
          label={gt`Full thread cards in folders`}
          value={preferences.fullCardsInFolders}
          onValueChange={(value) => update({ fullCardsInFolders: value })}
        />
      </SettingsSection>
      <Text className="px-2 text-sm text-foreground-muted">
        {gt`Layer triage shelves, a collapsible Pinned section, and folder layout options on top of the sidebar and Boring sidebar project folders.`}
      </Text>
    </View>
  );
}
