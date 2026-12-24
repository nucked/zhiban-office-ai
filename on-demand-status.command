#!/bin/sh
# 双击运行：查看智办 AI 按需启动配置、待命端口与后端服务状态。
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec /bin/sh "$SCRIPT_DIR/scripts/on-demand.sh" status
