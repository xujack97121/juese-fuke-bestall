#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
root="$PWD"; export RADAR_HOME="$root/.radar-runtime"
/bin/bash 本地图库/scripts/radar/setup.sh
children=()
cleanup() { for child in ${children[@]+"${children[@]}"}; do kill "$child" 2>/dev/null || true; done; }
trap cleanup EXIT
trap 'exit 0' INT TERM
if ! curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:18060/health 2>/dev/null | grep -q 'xiaohongshu-mcp'; then
  (cd "$RADAR_HOME"; export HOME="$RADAR_HOME/home" AUTH_TOKEN="$(cat token)" COOKIES_PATH="$RADAR_HOME/cookies.json"; exec ./xhs -port 127.0.0.1:18060) >>"$RADAR_HOME/xhs.log" 2>&1 & children+=("$!")
fi
if ! curl --noproxy '*' -fsS --max-time 2 -X POST -H 'X-Bestall-Radar: local' http://127.0.0.1:18061/health 2>/dev/null | grep -q 'bestall-radar'; then
  "$RADAR_HOME/venv/bin/python" 本地图库/scripts/radar/service.py >>"$RADAR_HOME/radar.log" 2>&1 & children+=("$!")
fi
echo '首次启动可能需要下载小红书浏览器。请保留此窗口，按 Control+C 停止本次启动的进程。'
/bin/bash 本地图库/scripts/start-local.sh /radar "$@" & web=$!; children+=("$web")
wait "$web"
wait
