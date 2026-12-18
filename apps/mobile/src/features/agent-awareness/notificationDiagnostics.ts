import Constants from "expo-constants";
import { Platform } from "react-native";

import { tryCopyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { loadAgentAwarenessDeviceId } from "../../persistence/imperative";
import { getAgentAwarenessRegistrationDiagnostics } from "./remoteRegistration";

// `pushSender` is the device file for the fork's personal FCM sender (.github/fork-push-sender):
// the relay cannot deliver to a fork build's Firebase project, so that sender needs this address.
export async function copyNotificationDiagnostics(): Promise<boolean> {
  const { pushToken, accountId, ...diagnostics } = getAgentAwarenessRegistrationDiagnostics();
  const deviceId = await loadAgentAwarenessDeviceId().catch(() => null);
  const packageName = Constants.expoConfig?.android?.package ?? null;
  const pushSender =
    Platform.OS === "android" && pushToken && accountId && deviceId && packageName
      ? {
          token: pushToken,
          deviceId,
          userId: accountId,
          packageName,
          appVersion: diagnostics.appVersion,
        }
      : null;
  return tryCopyTextWithHaptic(JSON.stringify({ ...diagnostics, pushSender }, null, 2), {
    target: "notification diagnostics",
  });
}
