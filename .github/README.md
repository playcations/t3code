# Not-so-boring sidebar: an unofficial T3 Code fork

A personal fork based on the T3 Code source code (`pingdotgg/t3code`). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. This page lists what the fork changes. For everything else, see the [original README](../README.md).

## Install

Download from this fork's [releases](https://github.com/playcations/t3code/releases). Each upstream nightly gets one release, named after that nightly:

- `T3-Code-…-arm64.apk` for Android. It installs as **T3 Code Preview**, next to the Play Store app.
- `T3-Code-…-x64.exe` for Windows. It replaces an installed T3 Code and updates itself from this fork. It is unsigned, so Windows warns before the first install. It has no WSL backend.
- `T3-Code-…-web.zip` for macOS and other desktops the fork doesn't build. In a T3 Code desktop app on the same nightly, choose **View → Use Custom Frontend…** and pick the unzipped folder.
- `nightly.yml`, which the Windows app reads to find updates.

There is no fork build for iOS, macOS or Linux.

## What's different

### Sidebar (web, desktop and Android)

The **Not-so-boring sidebar** is off by default. Turn it on in **Settings → General**, under **Boring sidebar (group by project)**; on web and desktop it shows once Boring sidebar is on. It adds Needs you, Failed, Completed and Working sections above the project folders and makes Pinned collapsible. A finished thread stays in Failed or Completed until you open it. Each part can be turned off on its own, along with these options:

- **Sort folders by latest completed**: the project with the most recently finished thread comes first.
- **Keep Working shelf with folders**: running threads wait in Working instead of their project folder.
- **Full thread cards in folders**: folder threads show the same details as other thread cards.

### Android

- **Update button**: when this fork has a newer build, the desktop app's update icon appears left of search in Chats. Tap it to download the APK, then confirm Android's install prompt. The first time, Android also asks you to allow installs from T3 Code Preview.
- **Unsent drafts**: a thread with text you haven't sent has desktop's pen before its title and a faint amber tint. Drafts stay on the device you typed them on.
- **Mark unread** is in a thread's menu.
- Reopening the app on a thread doesn't mark a run that finished while you were away as read straight away. The thread has to stay on screen for two seconds first.
- Notifications come from this fork's own Firebase project, because upstream's push service can't reach this app. They need the push sender running on an always-on machine: see [Notifications](FORK_ANDROID.md#notifications).

### Builds

- Each new upstream nightly is rebuilt with the fork's changes and published here. If the changes conflict or the build fails, `main` and the last release stay as they were and an issue opens.
- While that issue is open, the fork owner sees a red ⊗ in place of the update button on web and desktop, and at the top of Chats on Android. Clicking it starts an agent thread that fixes the failure.

[FORK_ANDROID.md](FORK_ANDROID.md) covers how the sync, releases and notifications work.

## Changing the fork

Upstream changes arrive with every nightly, so the fork keeps its edits to upstream files small:

- Build each feature on its own branch and merge it into `main`.
- Put fork code in new files and touch upstream files only to hook it in.
- Only add to upstream's sidebar. A fork section must not split a thread group, bring back a thread upstream hides, or drop anything a row shows. On mobile, the sections wrap upstream's list in `not-so-boring-sidebar/useThreadList.ts`, so its new list features carry over.
- Reuse upstream's look. When web, desktop or mobile already shows something, use the same icon asset, states and colours on the other clients, not a lookalike from another icon set. Don't design new ones unless asked.
- Leave every `package.json` as upstream has it. A changed one makes each build resolve all dependencies afresh, so an unrelated package release could fail it.
- `.github` belongs to the fork, so upstream never conflicts with it. That's why this page is here instead of the root `README.md`. GitHub shows it on the repository's front page.
