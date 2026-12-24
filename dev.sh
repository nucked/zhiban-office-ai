#!/bin/sh
# 智办 AI · 开发模式启动器
# 自动寻找可用的 Node.js（优先 PATH，其次 DSH 自带运行时），无需全局安装 pnpm。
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
  echo "macOS 也可以运行：brew install node" >&2
  exit 1
}

if [ ! -f "node_modules/vite/bin/vite.js" ] || [ ! -f "node_modules/express/package.json" ]; then
  echo "首次运行：正在安装项目依赖…"
  PNPM_JS="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs"
  if [ -f "$PNPM_JS" ]; then
    "$NODE" "$PNPM_JS" install
  elif command -v pnpm >/dev/null 2>&1; then
    pnpm install
  elif command -v npm >/dev/null 2>&1; then
    npm install
  else
    echo "缺少 node_modules，且找不到 pnpm/npm，无法自动安装依赖。" >&2
    exit 1
  fi
fi

exec "$NODE" scripts/dev.mjs "$@"
