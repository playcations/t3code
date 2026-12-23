import * as Application from "expo-application";
import { requireNativeModule } from "expo";
import { Directory, File, Paths } from "expo-file-system";
import { getMessages, msg } from "gt-react-native";

import * as Dialog from "../../components/ui/Dialog";
import { isAppActive, subscribeAppActive } from "../../lib/appState";
import { beginForegroundHandoff } from "../../lib/foreground-handoff";
import { flushThreadOutbox } from "../../state/thread-outbox";
import { flushComposerDrafts } from "../../state/use-composer-drafts";
import { type ForkUpdate, resolveForkUpdate, UPDATE_FEED_URL } from "./logic";

const CHECK_INTERVAL_MS = 10 * 60_000;
/** Only the fork's published APK updates from its releases; dev builds use another application id. */
const ENABLED = !__DEV__ && Application.applicationId === "com.t3tools.t3code.preview";

export interface ForkUpdateState {
  readonly update: ForkUpdate | null;
  /** 0-100 while downloading, otherwise null. */
  readonly percent: number | null;
  /** The update's APK is on the phone, waiting to be installed. */
  readonly downloaded: boolean;
}

let state: ForkUpdateState = { update: null, percent: null, downloaded: false };
let lastCheckedAt = 0;
let installing = false;
const listeners = new Set<() => void>();

function setState(next: Partial<ForkUpdateState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

const downloads = () => new Directory(Paths.cache, "fork-update");
const finishedDownload = (update: ForkUpdate) => new File(downloads(), `${update.versionCode}.apk`);

function deleteDownloads() {
  const directory = downloads();
  if (directory.exists) directory.delete();
}

async function check(): Promise<void> {
  lastCheckedAt = Date.now();
  try {
    const response = await fetch(UPDATE_FEED_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`Update feed returned ${response.status}`);
    const update = resolveForkUpdate(await response.json(), Application.nativeBuildVersion);
    if (update === null) deleteDownloads();
    const downloaded = update !== null && finishedDownload(update).exists;
    if (update?.versionCode !== state.update?.versionCode || downloaded !== state.downloaded) {
      setState({ update, downloaded });
    }
  } catch (error) {
    lastCheckedAt = 0;
    console.warn("[fork-update] could not check for an update", error);
  }
}

function checkIfDue() {
  if (!installing && Date.now() - lastCheckedAt >= CHECK_INTERVAL_MS) void check();
}

export function subscribeForkUpdate(listener: () => void): () => void {
  listeners.add(listener);
  if (!ENABLED) return () => listeners.delete(listener);
  checkIfDue();
  const stopActive = subscribeAppActive(checkIfDue);
  return () => {
    stopActive();
    listeners.delete(listener);
  };
}

export const readForkUpdate = () => state;

async function download(update: ForkUpdate): Promise<File> {
  const directory = downloads();
  const finished = finishedDownload(update);
  if (finished.exists) return finished;
  deleteDownloads();
  directory.create({ intermediates: true, idempotent: true });
  setState({ percent: 0 });
  // Renamed only once complete, so an interrupted download is never offered to the installer.
  const partial = new File(directory, `${finished.name}.part`);
  await File.downloadFileAsync(update.apkUrl, partial, {
    idempotent: true,
    onProgress: ({ bytesWritten, totalBytes }) => {
      const percent = totalBytes > 0 ? Math.floor((bytesWritten / totalBytes) * 100) : 0;
      if (percent !== state.percent) setState({ percent });
    },
  });
  await partial.move(finished);
  return finishedDownload(update);
}

/** Downloads the newest APK, or reuses the finished download, and opens Android's installer. */
export async function installForkUpdate(): Promise<void> {
  if (installing) return;
  installing = true;
  try {
    // The release may have been rebuilt or superseded since the button appeared.
    await check();
    if (state.update === null) return;
    const apk = await download(state.update);
    setState({ percent: null, downloaded: true });
    // Android blocks opening the installer from the background; the next tap reuses the download.
    if (!isAppActive()) return;
    // Installing, or allowing installs from this app the first time, can end the process.
    await Promise.all([flushComposerDrafts(), flushThreadOutbox()]);
    const endHandoff = beginForegroundHandoff();
    try {
      await requireNativeModule<{ openFile(uri: string, mimeType: string): Promise<void> }>(
        "T3NativeControls",
      ).openFile(apk.uri, "application/vnd.android.package-archive");
    } finally {
      endHandoff();
    }
  } catch (error) {
    console.warn("[fork-update] could not install the update", error);
    const m = await getMessages();
    Dialog.alert(m(msg("Update failed")), m(msg("Check the connection and try again.")));
  } finally {
    installing = false;
    if (state.percent !== null) setState({ percent: null });
  }
}
