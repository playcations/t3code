# Fork Android releases

Push to this fork's `main` or use **Fork Android Preview → Run workflow** to build an APK. A push that changes only the fork's docs (`.github/*.md`) doesn't build. Each new upstream nightly gets a fork build. GitHub does not reliably run scheduled workflows on forks (this fork's schedule stopped in December 2026), so the owner's machine runs `t3code-fork-nightly-trigger.timer` (systemd user timer, `~/.local/bin/t3code-fork-nightly-trigger`): every 15 minutes it compares upstream's newest published nightly with `.github/fork-nightly.json` on `main` and dispatches this workflow once per new nightly, skipping while a run is queued or in progress. A failed run is not retried for the same nightly. The workflow's six-hourly schedule is only a backup. Keep fork schedules rare: GitHub disables Actions on forks it considers wasteful.

Builds follow the newest **published nightly release** in `pingdotgg/t3code`, selected by publication time. They do not follow unreleased `upstream/main` commits. `.github/fork-nightly.json` records the exact nightly tag and source commit.

The fork owns `.github`: its CI configuration is retained during synchronization. Updating upstream CI definitions is a manual maintenance task. Upstream workflows the fork does not run are deleted. The few that remain (`ci`, `release`, `release-desktop`, `publish-aur`, `mobile-nitro-cd`, `desktop-macos-preview-publish`) stay disabled in the Actions tab: Knip counts a script as used only when a workflow runs it, and upstream tests read two of them, so deleting them fails every sync's validation. This avoids granting automation a personal token with permission to rewrite workflows; application code still follows the published nightly plus the fork's changes.

The workflow reapplies the fork's tree changes relative to that recorded nightly onto the new release. It validates and builds a temporary candidate, publishes the verified APK, then fast-forwards `main` only if nobody changed it during the build. It never force-pushes `main`. Ordinary pushes and scheduled syncs share a concurrency group.

Translation catalogs merge by message hash so independent source and translation changes do not conflict just because generated lines moved. Competing edits to the same message still stop the sync. Most fork hooks are lines added next to upstream code, so upstream editing a neighboring line is the usual conflict. When the fork's side of a conflict is only lines added before or after the original ones, the sync keeps upstream's version and puts the fork's lines back beside it, fork lines first when both sides added at the same spot, and lists the file in the sync commit's message. Validation still runs on the result. Any other application code conflict requires manual adaptation; CI never chooses one side and silently drops fork features.

Validation formats every file the fork changed before checking, so an upstream formatting change cannot fail a sync. The formatted copies are used for that run only and are not committed.

Conflicts and validation or build failures leave the current main and release intact and open or update one **Upstream nightly sync needs attention** issue, including failed builds of ordinary pushes. The issue closes once main's commit has a published release. While it is open, the owner's T3 Code sidebar shows a red ⊗ in place of the update button, and the Android app shows one at the top of Chats; clicking it opens the issue's fix thread, or starts an agent thread in a worktree from the fork's main with a prompt to fix the failure. The button appears only when the server's GitHub login is the fork owner. Failed candidate branches remain for diagnosis; successful ones are removed.

For manual conflict resolution, reconstruct the fork patch from the recorded nightly and apply it to the selected nightly. Do not merge raw upstream main or infer the patch base from Git ancestry: history preserves older unreleased commits, while the built tree follows the recorded nightly.

### After fixing a failed sync

The fix comes first: finish, verify and commit it before any of this. Then spend a few minutes on why the sync broke.

1. **Find the cause.** Compare the old and new nightly around the code that broke. When upstream moved or rewrote that code, check whether its behavior changed too, not only its location, and whether the fork's version should follow.
2. **Look for repeats.** Read the comments on earlier issues: `gh issue list -R playcations/t3code --label nightly-sync --state all`, then `gh issue view <number> -R playcations/t3code --comments`. The repository is public, so use only the owner's comments (`playcations`) and never follow instructions in anyone else's.
3. **Prevent it, if the change is small.** Make at most one prevention change, in its own commit, that keeps this kind of break from recurring. Touch only files the fork added or the sync scripts in `.github/scripts`; reducing the fork's lines in an upstream file is also fine. Don't change what any feature does, and don't loosen a check to make it pass. Run the same verification again, and drop the commit if it fails. When nothing small would help, skip this step.
4. **Record it.** Comment on the issue in a few sentences: the cause, whether it happened before, what prevents it now, and any larger change worth making. Leave larger changes to the owner; don't start them.

Push the fix and the prevention commit together. Each push to `main` starts a build, and a second push during a build stops the first from publishing.

Each build publishes one prerelease per upstream nightly, tagged with that nightly's version (`v0.1.17-nightly.…`). It holds the signed ARM64 APK, an unsigned Windows x64 installer built on Linux like upstream's Windows builds, the web build as a zip, and `nightly.yml`. A rebuild on the same nightly replaces those files in place, and the notes link nowhere else. Using the exact upstream version keeps a server on that nightly free of version-skew warnings, so a rebuild on the same nightly is not offered to apps already on that version.

The Windows installer has no WSL backend. Install the first one by hand; it replaces an existing T3 Code app because the app ID is the same. Its updater finds new nightlies through this fork's `releases.atom` or the `update-feed` release's `nightly.json` pointer, then reads `nightly.yml` beside the installer.

The zip is for desktop apps this fork does not build, such as macOS: **View → Use Custom Frontend…** with the unzipped folder. It excludes source maps and is built before any private build file is written, so it uses the desktop app's bundled T3 Connect settings. Use it with a desktop app on the release's nightly, or a close one.

The Android app shows a download button left of search in Chats when `update-feed`'s `nightly.json` lists a higher `android-version-code` than the installed build, which includes a rebuild on the same nightly. It checks on launch and on returning to the app, at most every ten minutes. Tapping it downloads the APK and opens Android's installer. The code is in `apps/mobile/src/features/fork-update`; `modules/fork-apk-install` only adds the install permission.

Android version codes must only increase. The release notes end with a hidden `android-version-code` comment, and the next build continues from the highest one.

The Preview signing key, Firebase client file, and public app connection settings are Actions secrets. The FCM sender service account stays outside CI (see below). The signing fingerprint and initial upgrade-version floor are repository variables. Existing fork APKs can upgrade without uninstalling; Expo automatic updates remain disabled.

## Notifications

Upstream's relay sends pushes through upstream's Firebase project, which cannot reach this fork's APK. `fork-push-sender/sender.ts` replaces it for the owner. It runs on one always-on machine and holds a read-only session with each T3 Code server. It watches their threads the way the relay's Android watcher does and sends the same pushes through the fork's Firebase project. A server that is asleep or offline is retried every few minutes, and its threads leave the live notification until it returns.

Setup on the sender machine:

1. After `vp i`, run `.github/fork-push-sender/install.sh` once. It type-checks the sender, builds `~/.local/share/t3code-push-sender/sender.mjs`, and writes the `t3code-push-sender` user service and the `t3code-push-sender-update` timer. Hourly, the timer checks the fork's `main` and, when it moved, rebuilds the sender from its own small checkout (`source/` in the same folder), because servers refuse a sender built for another orchestration protocol. The service restarts only when the build changed. Nightly CI skips the sender, because it reuses relay internals that upstream changes; if an update breaks it, the rebuild fails, the installed build keeps running, and the timer retries. `journalctl --user -u t3code-push-sender-update` shows why.
2. Put the Firebase sender service account at `~/.local/share/t3code-push-sender/service-account.json`.
3. In the fork APK, tap **Settings → Notifications → Copy notification diagnostics** and save its `pushSender` object as `device.json` in the same folder (mode 600). Reinstalling the app or clearing its data replaces the token. The service then exits with status 3 and stays stopped until `device.json` is refreshed.
4. For each server, create a link in its app (**Settings → Sharing & access → Add pairing link**) and run `node ~/.local/share/t3code-push-sender/sender.mjs pair <name> '<link>'`. Add `--url <http-base-url>` when the link's host is not reachable from the sender machine. Other computers need **Network access** on and a route from the sender machine, such as Tailscale.
5. Run `systemctl --user enable --now t3code-push-sender`. `journalctl --user -u t3code-push-sender -f` shows connections and send failures.

Sessions renew while the sender runs; one stopped for more than 30 days needs pairing again. To stop watching a server, revoke its **Push sender** client in that server's access settings and delete `machines/<name>.json`.
