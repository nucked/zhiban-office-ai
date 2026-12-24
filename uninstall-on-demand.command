#!/bin/sh
# 双击运行：卸载智办 AI 按需启动配置并停止正在运行的服务。
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec /bin/sh "$SCRIPT_DIR/scripts/on-demand.sh" uninstall
