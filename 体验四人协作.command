#!/bin/zsh
set -eu
cd -- "${0:A:h}"
umask 077
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' ; then
  for candidate in "$HOME"/.nvm/versions/node/v24.*/bin(N) /opt/homebrew/opt/node@24/bin /opt/homebrew/bin /usr/local/bin; do
    if [[ -x "$candidate/node" ]]; then
      export PATH="$candidate:$PATH"
      break
    fi
  done
fi
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  print '运行本机演练需要 Node.js 24。也可在 Forma 中手动导入 docs/examples/favorites.json。'
  exit 1
fi
if [[ ! -x ./bin/forma ]]; then
  make build
fi
exec node scripts/collection-handoff.mjs --demo
