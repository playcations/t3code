import { useGT } from "gt-react-native";

import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { useNotSoBoringPreferences } from "./preferences";

export function NotSoBoringSidebarLabsSection() {
  const gt = useGT();
  const { preferences, update } = useNotSoBoringPreferences();

  return (
    <>
      <SettingsSwitchRow
        icon="sidebar.left"
        label={gt`Not-so-boring sidebar`}
        subtitle={gt`Layer triage shelves, a collapsible Pinned section, and folder layout options on top of the sidebar and Boring sidebar project folders.`}
        value={preferences.enabled}
        onValueChange={(value) => update({ enabled: value })}
      />
      {preferences.enabled ? (
        <>
          <SettingsSwitchRow
            icon="pin"
            label={gt`Collapsible Pinned section`}
            value={preferences.collapsiblePinnedEnabled}
            onValueChange={(value) => update({ collapsiblePinnedEnabled: value })}
          />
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
            icon="text.alignleft"
            label={gt`Full thread cards in folders`}
            value={preferences.fullCardsInFolders}
            onValueChange={(value) => update({ fullCardsInFolders: value })}
          />
          <SettingsSwitchRow
            icon="clock"
            label={gt`Sort folders by latest completed`}
            value={preferences.sortFoldersByLatestCompletion}
            onValueChange={(value) => update({ sortFoldersByLatestCompletion: value })}
          />
        </>
      ) : null}
    </>
  );
}
