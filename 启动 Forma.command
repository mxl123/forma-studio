#!/bin/zsh
set -eu
cd -- "${0:A:h}"
detect_lan_ip() {
  local iface ip re='^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)'
  iface=$(route -n get default 2>/dev/null | awk '/interface: /{print $2}')
  for candidate in "$iface" en0 en1; do
    [[ -n "$candidate" ]] || continue
    ip=$(ipconfig getifaddr "$candidate" 2>/dev/null || true)
    if [[ "$ip" =~ $re ]]; then
      print -r -- "$ip"
      return 0
    fi
  done
  return 1
}
origin="${FORMA_ORIGIN:-}"
if [[ -z "$origin" ]]; then
  host="${FORMA_LAN_HOST:-}"
  [[ -n "$host" ]] || host=$(detect_lan_ip || true)
  if [[ -n "$host" ]]; then
    origin="http://$host:7821"
  else
    origin="http://127.0.0.1:7821"
  fi
fi
url="$origin"
if [[ ! -x ./bin/forma ]]; then
  print "未找到本机程序，正在从源代码构建…"
  make build
fi
if curl -fsS --max-time 2 "$url/api/config" 2>/dev/null | grep -q '"registrationCode"'; then
  open "$url"
  exit 0
fi
export FORMA_ORIGIN="$url"
umask 077
if [[ -r data/rooms-project-id && -z "${FORMA_CONNECTORS_FILE:-}" ]]; then
  if [[ ! -x ./bin/rooms ]]; then
    make rooms
  fi
  ./scripts/with-rooms.sh "$(<data/rooms-project-id)" &
else
  ./bin/forma &
fi
server=$!
trap 'kill -TERM "$server" 2>/dev/null || true' EXIT
for attempt in {1..50}; do
  if ! kill -0 "$server" 2>/dev/null; then
    print "未能启动，请检查端口和上方提示。"
    exit 1
  fi
  if curl -fsS --max-time 1 "$url/healthz" >/dev/null 2>&1; then
    open "$url"
    print "已启动 $url 。保留此窗口，按 Control+C 停止服务。"
    wait "$server"
    exit 0
  fi
  sleep .2
done
print "暂时无法连接本机服务，请检查数据库和端口。"
exit 1
