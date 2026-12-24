#!/bin/sh
# 双击运行：安装“打开 Office 插件时才自动启动本地服务”的 macOS 按需配置（只需一次）。
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec /bin/sh "$SCRIPT_DIR/scripts/on-demand.sh" install
