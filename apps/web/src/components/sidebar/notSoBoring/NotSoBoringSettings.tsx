import { useGT } from "gt-react";

import { SettingsRow } from "../../settings/settingsLayout";
import { Switch } from "../../ui/switch";
import {
  updateNotSoBoringPreferences,
  useNotSoBoringPreferences,
  type NotSoBoringPreferences,
} from "./preferences";

type FeatureKey = Exclude<keyof NotSoBoringPreferences, "enabled" | `${string}Expanded`>;

function NotSoBoringFeatureRow(props: {
  feature: FeatureKey;
  title: string;
  description?: string;
  checked: boolean;
}) {
  return (
    <SettingsRow
      devicePreference
      className="px-0 py-2 sm:px-0"
      title={props.title}
      description={props.description}
      control={
        <Switch
          checked={props.checked}
          onCheckedChange={(checked) =>
            updateNotSoBoringPreferences({ [props.feature]: Boolean(checked) })
          }
          aria-label={props.title}
        />
      }
    />
  );
}

/** Under the boring sidebar setting: the not-so-boring layout and each of its parts. */
export function NotSoBoringSidebarSettings() {
  const gt = useGT();
  const preferences = useNotSoBoringPreferences();
  const title = gt`Not-so-boring sidebar`;
  return (
    <SettingsRow
      devicePreference
      className="px-0 py-2 sm:px-0"
      title={title}
      description={gt`Adds Needs you, Failed, Completed and Working sections above the project folders and makes Pinned collapsible. Finished threads stay in Failed or Completed until you open them.`}
      control={
        <Switch
          checked={preferences.enabled}
          onCheckedChange={(checked) => updateNotSoBoringPreferences({ enabled: Boolean(checked) })}
          aria-label={title}
        />
      }
    >
      {preferences.enabled ? (
        <div className="mt-2 border-l-2 border-border/60 ps-3">
          <NotSoBoringFeatureRow
            feature="collapsiblePinnedEnabled"
            title={gt`Collapsible Pinned section`}
            checked={preferences.collapsiblePinnedEnabled}
          />
          <NotSoBoringFeatureRow
            feature="needsYouShelfEnabled"
            title={gt`Needs you section`}
            checked={preferences.needsYouShelfEnabled}
          />
          <NotSoBoringFeatureRow
            feature="failedShelfEnabled"
            title={gt`Failed section`}
            checked={preferences.failedShelfEnabled}
          />
          <NotSoBoringFeatureRow
            feature="completedShelfEnabled"
            title={gt`Completed section`}
            checked={preferences.completedShelfEnabled}
          />
          <NotSoBoringFeatureRow
            feature="keepWorkingShelfWithFolders"
            title={gt`Keep Working shelf with folders`}
            description={gt`Running threads wait in Working instead of their project folder.`}
            checked={preferences.keepWorkingShelfWithFolders}
          />
          <NotSoBoringFeatureRow
            feature="fullCardsInFolders"
            title={gt`Full thread cards in folders`}
            description={gt`Folder threads show the details from your sidebar thread card.`}
            checked={preferences.fullCardsInFolders}
          />
          <NotSoBoringFeatureRow
            feature="sortFoldersByLatestCompletion"
            title={gt`Sort folders by latest completed`}
            description={gt`The project with the most recently finished thread comes first. Pinned projects stay on top.`}
            checked={preferences.sortFoldersByLatestCompletion}
          />
        </div>
      ) : null}
    </SettingsRow>
  );
}
