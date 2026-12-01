#!/bin/bash
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/../../.." && pwd)"
runtime="$root/.radar-runtime"
revision=02a448c20f7bb029b68781bbc66396110a6ec9b9
mkdir -p "$runtime/home"; chmod 700 "$runtime"
cd "$runtime"
if [[ "$(uname -ms)" != 'Darwin arm64' ]]; then echo '本启动器适用于 Apple Silicon Mac。'; exit 1; fi
fetch() {
  curl -fLsS --retry 2 --connect-timeout 12 --max-time 180 "$1" -o "$3.part"
  printf '%s  %s\n' "$2" "$3.part" | shasum -a 256 -c -
  mv "$3.part" "$3"
}
if [[ ! -f "TrendRadar-$revision/config/config.yaml" ]]; then
  fetch "https://codeload.github.com/sansan0/TrendRadar/tar.gz/$revision" d813179e3860717f850520f8d332a245b5b566809cf88769c92ee6891028304b trend.tar.gz
  tar xzf trend.tar.gz
fi
if [[ ! -x xhs ]]; then
  fetch 'https://github.com/xpzouying/xiaohongshu-mcp/releases/download/v2.8.0/xiaohongshu-mcp-darwin-arm64' 0153025d0c3b05d51e93f8d281fd05bbcc4c63727a9ff54f174c2449b674384b xhs
  chmod 700 xhs
fi
if [[ ! -x venv/bin/python ]]; then
  python="${RADAR_PYTHON:-$(command -v python3.12 || true)}"
  [[ -x "$python" ]] || python="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python"
  [[ -x "$python" ]] || { echo '请安装 Python 3.12 或通过 RADAR_PYTHON 指定路径。'; exit 1; }
  "$python" -m venv venv
fi
venv/bin/python -c 'import requests, yaml' 2>/dev/null || venv/bin/python -m pip install 'requests==2.33.0' 'PyYAML==6.0.3'
[[ -s token ]] || openssl rand -hex 32 > token
