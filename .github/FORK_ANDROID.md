# Fork Android releases

Push to this fork's `main` or use **Fork Android Preview → Run workflow** to build an APK. The same workflow checks for a new upstream nightly every hour, so each upstream nightly gets a fork build; a check with no new nightly stops before building.

Builds follow the newest **published nightly release** in `pingdotgg/t3code`, selected by publication time. They do not follow unreleased `upstream/main` commits. `.github/fork-nightly.json` records the exact nightly tag and source commit.

The fork owns `.github`: its CI configuration is retained during synchronization. Updating upstream CI definitions is a manual maintenance task. Upstream workflows the fork does not run are deleted. The few that remain (`ci`, `release`, `release-desktop`, `publish-aur`, `mobile-nitro-cd`, `desktop-macos-preview-publish`) stay disabled in the Actions tab: Knip counts a script as used only when a workflow runs it, and upstream tests read two of them, so deleting them fails every sync's validation. This avoids granting automation a personal token with permission to rewrite workflows; application code still follows the published nightly plus the fork's changes.

The workflow reapplies the fork's tree changes relative to that recorded nightly onto the new release. It validates and builds a temporary candidate, publishes the verified APK, then fast-forwards `main` only if nobody changed it during the build. It never force-pushes `main`. Ordinary pushes and scheduled syncs share a concurrency group.

Translation catalogs merge by message hash so independent source and translation changes do not conflict just because generated lines moved. Competing edits to the same message still stop the sync. Application code conflicts require manual adaptation; CI never chooses one side and silently drops fork features.

Conflicts and validation or build failures leave the current main and release intact and open or update one **Upstream nightly sync needs attention** issue, including failed builds of ordinary pushes. The issue closes once main's commit has a published release. While it is open, the owner's T3 Code sidebar shows a red ⊗ in place of the update button; clicking it starts an agent thread in a worktree from the fork's main with a prompt to fix the failure. The button appears only when the server's GitHub login is the fork owner. Failed candidate branches remain for diagnosis; successful ones are removed.

For manual conflict resolution, reconstruct the fork patch from the recorded nightly and apply it to the selected nightly. Do not merge raw upstream main or infer the patch base from Git ancestry: history preserves older unreleased commits, while the built tree follows the recorded nightly.

Each build also publishes an unsigned Windows x64 desktop installer as a prerelease tagged with the upstream nightly version (`v0.1.17-nightly.…`), built on Linux like upstream's Windows builds. Its update feed is this fork: the updater reads `releases.atom`, where it skips the `android-preview-*` tags, or the `update-feed` release's `nightly.json` pointer. Using the exact upstream version keeps a server on that nightly free of version-skew warnings, so a rebuild on the same nightly replaces that release's installer but is not offered to apps already on that version. The installer has no WSL backend. Install the first one by hand; it replaces an existing T3 Code app because the app ID is the same.

Each Android release also carries `t3-code-web-….zip`, the web build of the same tree (without source maps) for the desktop app's **View → Use Custom Frontend…**. It is built before any private build file is written, so it uses the desktop app's bundled T3 Connect settings. Use it with a desktop app on the nightly named in the release notes, or a close one.

The Preview signing key, Firebase client file, and public app connection settings are Actions secrets. The FCM sender service account stays outside CI. The signing fingerprint and initial upgrade-version floor are repository variables. Existing fork APKs can upgrade without uninstalling; Expo automatic updates remain disabled.
