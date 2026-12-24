#!/bin/sh
# 智办 AI · 生产式本地运行启动器（需要先构建 dist，或运行过 pnpm build / ./build.sh）
# 自动寻找可用的 Node.js，无需全局安装 pnpm。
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

if [ ! -f "dist/index.html" ]; then
  echo "尚未构建前端。正在尝试构建…"
  if [ -f "node_modules/typescript/bin/tsc" ] && [ -f "node_modules/vite/bin/vite.js" ]; then
    "$NODE" node_modules/typescript/bin/tsc --noEmit
    "$NODE" node_modules/vite/bin/vite.js build
  else
    echo "缺少依赖或构建产物。请先运行 ./install-on-demand.command（会自动安装依赖并构建），或运行 pnpm install && pnpm build。" >&2
    exit 1
  fi
fi

exec "$NODE" scripts/start.mjs "$@"
