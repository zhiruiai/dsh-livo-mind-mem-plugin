#!/usr/bin/env bash
# Run from the source root with an isolated desktop bus and synthetic credentials.
set -euo pipefail
umask 077
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export CREDENTIALS_DIRECTORY="$work"
head -c 32 /dev/urandom > "$work/mindmem.key"
chmod 0400 "$work/mindmem.key"
node scripts/vault-smoke.mjs
node scripts/dual-smoke.mjs
node scripts/benchmark-encryption.mjs 2 2

unset CREDENTIALS_DIRECTORY
export XDG_DATA_HOME="$work/data" XDG_RUNTIME_DIR="$work/run"
mkdir "$XDG_DATA_HOME" "$XDG_RUNTIME_DIR"
dbus-run-session -- bash -se <<'DESKTOP'
set -euo pipefail
export GNOME_KEYRING_CONTROL="$XDG_RUNTIME_DIR/keyring"
head -c 32 /dev/urandom | base64 | gnome-keyring-daemon --unlock --components=secrets >/dev/null
MINDMEM_KEYRING_ID=$(node -p 'crypto.randomUUID()')
export MINDMEM_KEYRING_ID
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" |
  /usr/bin/secret-tool store --label='MindMem test' application mindmem device "$MINDMEM_KEYRING_ID"
tool=lib/memory/storage.js
node "$tool" init "$XDG_RUNTIME_DIR/db" local >/dev/null
if CREDENTIALS_DIRECTORY='' node "$tool" check "$XDG_RUNTIME_DIR/db" 2>/dev/null; then exit 1; fi
if MINDMEM_KEYRING_ID=$(node -p 'crypto.randomUUID()') node "$tool" check "$XDG_RUNTIME_DIR/db" 2>/dev/null; then exit 1; fi
node scripts/benchmark-encryption.mjs 2 2
DESKTOP
