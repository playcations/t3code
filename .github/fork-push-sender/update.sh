#!/usr/bin/env bash
# Rebuilds the push sender when the fork's main moves. install.sh copies this into the sender's
# home and runs it from a timer. Any failure leaves the installed build running; the next run retries.
set -euo pipefail

home="${T3CODE_PUSH_SENDER_HOME:-$HOME/.local/share/t3code-push-sender}"
fork=https://github.com/playcations/t3code.git

latest="$(git ls-remote "$fork" refs/heads/main | cut -f1)"
[[ "$latest" =~ ^[a-f0-9]{40}$ ]] || { echo "Could not read the fork's main." >&2; exit 1; }
if [[ "$latest" == "$(cat "$home/built-commit" 2>/dev/null || true)" ]]; then
  echo "Already built from $latest."
  exit 0
fi

mkdir -p "$home/source"
cd "$home/source"
[[ -d .git ]] || git init -q
git fetch -q --depth 1 "$fork" "$latest"
git checkout -q -f --detach "$latest"
# Only what the sender, its bundler and its type check need.
vp i --frozen-lockfile --ignore-scripts --filter . \
  --filter '{./infra/relay}...' \
  --filter '{./packages/client-runtime}...' --filter '{./scripts}...' --filter '{./oxlint-plugin-t3code}...'
.github/fork-push-sender/install.sh
printf '%s\n' "$latest" >"$home/built-commit"
echo "Push sender is up to date with $latest."
