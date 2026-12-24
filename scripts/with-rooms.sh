#!/bin/sh
# Start a private, local Forma instance with the study room example.
set -eu
cd "$(dirname "$0")/.."
if [ "$#" -ne 1 ] || [ "${#1}" -gt 64 ]; then
  echo "Usage: $0 PROJECT_ID" >&2
  exit 2
fi
case ${1:-} in
  ''|*[!a-zA-Z0-9_-]*) echo "Usage: $0 PROJECT_ID" >&2; exit 2 ;;
esac
if [ -n "${FORMA_CONNECTORS_FILE:-}" ]; then
  echo "A connector catalog is already configured. See docs/rooms.md to merge catalogs." >&2
  exit 2
fi
if [ ! -x ./bin/forma ] || [ ! -x ./bin/rooms ]; then
  echo "Build with 'make build rooms' first." >&2
  exit 2
fi

umask 077
dir=$(mktemp -d "${TMPDIR:-/tmp}/forma-rooms.XXXXXXXX")
cleanup() {
  trap - EXIT INT TERM HUP
  for child in ${studio:-} ${rooms:-}; do
    kill "$child" 2>/dev/null || true
    wait "$child" 2>/dev/null || true
  done
  rm -f "$dir/catalog.json" "$dir/ready"
  rmdir "$dir"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

sed "s/YOUR_PROJECT_ID/$1/g" docs/examples/rooms-connectors.json > "$dir/catalog.json"
FORMA_SECRET_ROOMS=$(openssl rand -hex 32)
export FORMA_SECRET_ROOMS
./bin/rooms > "$dir/ready" &
rooms=$!
# Do not forward credentials to a process already occupying the port.
tries=0
while [ ! -s "$dir/ready" ]; do
  if ! kill -0 "$rooms" 2>/dev/null || [ "$tries" -ge 100 ]; then
    echo "Rooms API did not start." >&2
    exit 1
  fi
  tries=$((tries + 1))
  sleep 0.1
done
cat "$dir/ready"
FORMA_CONNECTORS_FILE="$dir/catalog.json" ./bin/forma &
studio=$!
while kill -0 "$studio" 2>/dev/null; do
  if ! kill -0 "$rooms" 2>/dev/null; then
    echo "Rooms API stopped." >&2
    exit 1
  fi
  sleep 1
done
wait "$studio"
