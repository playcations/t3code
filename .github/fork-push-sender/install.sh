#!/usr/bin/env bash
# Builds the push sender into its home and (re)writes its systemd user service.
# Rerun after pulling fork updates; a running service restarts onto the new build.
# Nightly CI skips the sender, so a type error from an upstream relay change stops here instead.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
home="${T3CODE_PUSH_SENDER_HOME:-$HOME/.local/share/t3code-push-sender}"
node="$(command -v node)"

(cd "$repo" && vp run check .github/fork-push-sender/sender.ts)

mkdir -p "$home/machines"
chmod 700 "$home" "$home/machines"
"$repo/scripts/node_modules/.bin/esbuild" "$here/sender.ts" \
  --bundle --platform=node --format=esm --target=node24 --log-level=warning \
  --banner:js="import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);" \
  --outfile="$home/sender.mjs"

unit="$HOME/.config/systemd/user/t3code-push-sender.service"
mkdir -p "$(dirname "$unit")"
cat >"$unit" <<EOF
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
EOF
systemctl --user daemon-reload
if systemctl --user is-active --quiet t3code-push-sender.service; then
  systemctl --user restart t3code-push-sender.service
fi
echo "Built $home/sender.mjs and wrote $unit"
