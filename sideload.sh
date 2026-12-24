#!/bin/sh
# 智办 AI · macOS 侧载启动器（无需全局 pnpm）
# 用法：./sideload.sh        安装侧载清单
#       ./sideload.sh --remove 移除侧载清单
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$SCRIPT_DIR"

node_ok() {
  [ -n "${1:-}" ] && [ -x "$1" ] && "$1" -e '
    const [major, minor] = process.versions.node.split(".").map(Number);
    process.exit(major > 20 || (major === 20 && minor >= 19) ? 0 : 1);
  ' 2>/dev/null
}

find_node() {
  if command -v node >/dev/null 2>&1 && node_ok "$(command -v node)"; then
    command -v node
    return 0
  fi
  for candidate in \
    "${DSH_NODE:-}" \
    "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" \
    "$HOME/.volta/bin/node" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "$HOME/.nvm/current/bin/node"; do
    if node_ok "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done
  for candidate in "$HOME"/.nvm/versions/node/*/bin/node; do
    if node_ok "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

NODE=$(find_node) || {
  echo "未找到 Node.js（需要 20.19 或更高版本）。" >&2
  echo "请安装 Node.js 后重试：https://nodejs.org/zh-cn/download" >&2
  exit 1
}

exec "$NODE" scripts/sideload.mjs "$@"
