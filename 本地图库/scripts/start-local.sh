#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
entry="${1:?需要入口路径}"
case "$entry" in /poses|/gallery|/workbench|/radar) ;; *) echo '未知入口'; exit 1;; esac
shift
url="http://127.0.0.1:5273"
if ! command -v node >/dev/null; then
  export PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
fi
if ! command -v node >/dev/null; then
  echo '需要 Node.js 24 或更高版本。安装后重新打开本启动器。'; exit 1
fi
if [[ ! -f dist/index.html || ! -f local-data/stats.json || ! -f node_modules/vite/bin/vite.js ]]; then
  echo '本地文件不完整，请按项目根目录的《本地图库使用说明.md》恢复。'; exit 1
fi
if /usr/bin/curl --noproxy '*' -fsS --max-time 1 "$url/data/stats.json" 2>/dev/null | /usr/bin/cmp -s - local-data/stats.json; then
  echo "本地服务已运行：$url$entry"
  [[ "${1:-}" == '--no-open' ]] || /usr/bin/open "$url$entry"
  exit 0
fi
echo "本地入口：${url}${entry}（仅本机可访问）"
echo '请保留此窗口；按 Control+C 停止服务。'
options=()
if [[ "${1:-}" != '--no-open' ]]; then options+=(--open "$entry"); fi
exec node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5273 --strictPort ${options[@]+"${options[@]}"}
