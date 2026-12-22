#!/usr/bin/env bash
# Builds the push sender into its home and (re)writes its systemd user service, plus the hourly
# timer that repeats this from the fork's main (update.sh). A running service restarts onto a new build.
# Nightly CI skips the sender, so a type error from an upstream relay change stops here instead.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
home="${T3CODE_PUSH_SENDER_HOME:-$HOME/.local/share/t3code-push-sender}"
node="$(command -v node)"
vp="$(command -v vp)"

(cd "$repo" && vp exec effect-tsgo vp check .github/fork-push-sender/sender.ts)

mkdir -p "$home/machines"
chmod 700 "$home" "$home/machines"
"$repo/scripts/node_modules/.bin/esbuild" "$here/sender.ts" \
  --bundle --platform=node --format=esm --target=node24 --log-level=warning \
  --banner:js="import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);" \
  --outfile="$home/sender.next.mjs"
# Without a command it prints its usage, which proves the bundle loads.
usage="$("$node" "$home/sender.next.mjs" 2>&1 || true)"
if [[ "$usage" != *"sender watch"* ]]; then
  printf 'The new build does not start:\n%s\n' "$usage" >&2
  exit 1
fi
changed=true
cmp -s "$home/sender.next.mjs" "$home/sender.mjs" && changed=false
mv "$home/sender.next.mjs" "$home/sender.mjs"
# Replaced by rename: update.sh may be the script running this one.
cp "$here/update.sh" "$home/update.next.sh"
mv "$home/update.next.sh" "$home/update.sh"

units="$HOME/.config/systemd/user"
mkdir -p "$units"
cat >"$units/t3code-push-sender.service" <<UNIT
[Unit]
Description=T3 Code agent notifications for the fork's Android app
Wants=network-online.target
After=network-online.target

[Service]
Environment=T3CODE_PUSH_SENDER_HOME=$home
ExecStart=$node $home/sender.mjs watch
Restart=always
RestartSec=30
# Exit 3 means Firebase no longer knows the phone's token: refresh device.json first.
RestartPreventExitStatus=3

[Install]
WantedBy=default.target
UNIT
cat >"$units/t3code-push-sender-update.service" <<UNIT
[Unit]
Description=Rebuild the T3 Code push sender when the fork's main moves

[Service]
Type=oneshot
Environment=T3CODE_PUSH_SENDER_HOME=$home
Environment=PATH=$(dirname "$node"):$(dirname "$vp"):/usr/local/bin:/usr/bin:/bin
ExecStart=$home/update.sh
TimeoutStartSec=15min
Nice=10
UNIT
cat >"$units/t3code-push-sender-update.timer" <<UNIT
[Unit]
Description=Check hourly for a newer T3 Code push sender

[Timer]
OnCalendar=hourly
RandomizedDelaySec=5min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now t3code-push-sender-update.timer
if $changed && systemctl --user is-active --quiet t3code-push-sender.service; then
  systemctl --user restart t3code-push-sender.service
fi
echo "Installed $home/sender.mjs (changed: $changed)"
