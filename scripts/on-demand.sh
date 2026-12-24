#!/bin/sh
# 智办 AI · macOS「打开插件时才启动」的按需服务管理
#
# 不是开机启动 Node 服务：
#   - 登录后由 launchd 只在 localhost:3001 上待命监听；
#   - Office 插件第一次访问 3001 时，launchd 才运行 launchd-proxy；
#   - proxy 再启动真正的 HTTPS Node 服务（内部端口 39870）并转发连接。
# 用法：on-demand.sh install | uninstall | status
set -eu

LABEL="com.zhiban.office-ai.on-demand"
LEGACY_LABEL="com.zhiban.office-ai.local-server"
BACKEND_PORT=39870
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_ROOT=$(cd "$SCRIPT_DIR/.." && pwd -P)
AGENT_DIR="$HOME/Library/LaunchAgents"
PLIST="$AGENT_DIR/$LABEL.plist"
LEGACY_PLIST="$AGENT_DIR/$LEGACY_LABEL.plist"
LOG_DIR="$HOME/Library/Logs/ZhibanAI"
RUNTIME_DIR="$HOME/Library/Application Support/ZhibanAI"
DOMAIN="gui/$(id -u)"

find_node() {
  if command -v node >/dev/null 2>&1 && "$(command -v node)" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null; then
    command -v node
    return 0
  fi
  for candidate in \
    "${DSH_NODE:-}" \
    "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" \
    "$HOME/.volta/bin/node" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node"; do
    if [ -n "$candidate" ] && [ -x "$candidate" ] && "$candidate" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

is_loaded() {
  label=$1
  /bin/launchctl print "$DOMAIN/$label" >/dev/null 2>&1
}

port_has_listener() {
  /usr/sbin/lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

# 只结束工作目录属于本项目或本项目运行副本的 Node 进程。
kill_our_listeners() {
  for port in "$@"; do
    for pid in $(/usr/sbin/lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true); do
      cwd=$(/usr/sbin/lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1 || true)
      case "$cwd" in
        "$PROJECT_ROOT"|"$PROJECT_ROOT"/*|"$RUNTIME_DIR"|"$RUNTIME_DIR"/*)
          kill -TERM "$pid" 2>/dev/null || true
          ;;
      esac
    done
  done
}

stop_job_and_backend() {
  for label in "$LABEL" "$LEGACY_LABEL"; do
    if is_loaded "$label"; then
      /bin/launchctl kill SIGTERM "$DOMAIN/$label" 2>/dev/null || true
    fi
  done
  sleep 0.3
  kill_our_listeners "$BACKEND_PORT" 3002 3001
}

print_status() {
  echo "== 智办 AI 按需启动状态 =="
  if is_loaded "$LABEL"; then
    echo "✓ 按需启动配置已注册（${LABEL}）"
    /bin/launchctl print "$DOMAIN/$LABEL" 2>/dev/null | awk '/^\t(state|pid|runs|last exit code) = /{print "  " $0}' | head -8
    if [ -f "$PLIST" ]; then echo "  配置文件：$PLIST"; fi
    if [ -f "$RUNTIME_DIR/launchd-proxy" ]; then echo "  运行副本：$RUNTIME_DIR"; fi
  else
    echo "• 尚未安装按需启动配置（launchd 中没有 ${LABEL}）"
    echo "  安装：./install-on-demand.command"
    return 0
  fi
  if /bin/launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -q 'service name = 3001'; then
    echo "  端口 3001 待命监听：是（launchd 持有，打开 Office 插件时才会唤起服务）"
  else
    echo "  端口 3001 待命监听：否——请重新运行 ./install-on-demand.command"
  fi
  if port_has_listener "$BACKEND_PORT"; then
    echo "  当前后端 Node 服务：正在运行（由插件访问触发）"
  else
    echo "  当前后端 Node 服务：未运行（等待插件访问）"
  fi
  echo "  日志：$LOG_DIR/on-demand.out.log 与 on-demand.err.log"
  echo "  注意：直接访问 https://localhost:3001/api/health 会主动触发按需启动。"
}

uninstall() {
  for label in "$LABEL" "$LEGACY_LABEL"; do
    if is_loaded "$label"; then
      /bin/launchctl bootout "$DOMAIN/$label" 2>/dev/null || true
    fi
  done
  sleep 0.4
  kill_our_listeners "$BACKEND_PORT" 3002 3001
  if [ -f "$PLIST" ]; then rm -f "$PLIST"; fi
  if [ -f "$LEGACY_PLIST" ]; then rm -f "$LEGACY_PLIST"; fi

  # 固定路径：仅清理本项目自己的运行副本。
  case "$RUNTIME_DIR" in
    "$HOME/Library/Application Support/ZhibanAI")
      if [ -d "$RUNTIME_DIR" ]; then rm -rf "$RUNTIME_DIR"; fi
      ;;
    *)
      echo "跳过异常的运行副本路径：$RUNTIME_DIR" >&2
      ;;
  esac
  echo "已卸载按需启动配置，并停止正在运行的本地服务。"
  echo "以后手动启动可使用 ./dev.sh 或 ./start.sh。"
}

install() {
  if [ "$(uname -s)" != "Darwin" ]; then
    echo "按需启动配置使用 macOS launchd，只支持 macOS。其他系统请使用 ./dev.sh 或 ./start.sh。" >&2
    exit 1
  fi
  if [ ! -f "$PROJECT_ROOT/start.sh" ] || [ ! -f "$PROJECT_ROOT/scripts/macos-launchd-proxy.c" ]; then
    echo "项目文件不完整：缺少 start.sh 或 launchd proxy 源码。" >&2
    exit 1
  fi

  NODE=$(find_node) || {
    echo "未找到可用的 Node.js（需要 20.19 或更高版本）。" >&2
    exit 1
  }
  # 让依赖安装的 postinstall 脚本也能找到 node（例如 DSH 自带运行时的情况）。
  NODE_DIR=$(dirname "$NODE")
  case ":$PATH:" in
    *":$NODE_DIR:"*) ;;
    *) PATH="$NODE_DIR:$PATH"; export PATH ;;
  esac
  if ! command -v cc >/dev/null 2>&1; then
    echo "找不到 C 编译器 cc（需要安装 Xcode Command Line Tools：xcode-select --install）。" >&2
    exit 1
  fi

  # 首次安装（例如刚从 GitHub clone 下来）如缺少依赖/构建产物，自动安装并构建。
  if [ ! -f "$PROJECT_ROOT/dist/index.html" ] || [ ! -f "$PROJECT_ROOT/node_modules/vite/bin/vite.js" ] || [ ! -f "$PROJECT_ROOT/node_modules/typescript/bin/tsc" ]; then
    echo "首次安装：安装依赖并构建任务窗格（可能需要几分钟）…"
    if [ ! -f "$PROJECT_ROOT/node_modules/vite/bin/vite.js" ] || [ ! -f "$PROJECT_ROOT/node_modules/express/package.json" ]; then
      PNPM_JS="${PNPM_BIN_JS:-$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs}"
      if [ -f "$PNPM_JS" ]; then
        (cd "$PROJECT_ROOT" && "$NODE" "$PNPM_JS" install --frozen-lockfile)
      elif command -v pnpm >/dev/null 2>&1; then
        (cd "$PROJECT_ROOT" && pnpm install --frozen-lockfile)
      elif command -v npm >/dev/null 2>&1; then
        (cd "$PROJECT_ROOT" && npm install)
      else
        echo "找不到 pnpm/npm。请先安装 Node.js 与 pnpm，然后在项目目录运行 pnpm install。" >&2
        exit 1
      fi
    fi
    if [ -f "$PROJECT_ROOT/node_modules/typescript/bin/tsc" ] && [ -f "$PROJECT_ROOT/node_modules/vite/bin/vite.js" ]; then
      (cd "$PROJECT_ROOT" && "$NODE" node_modules/typescript/bin/tsc --noEmit && "$NODE" node_modules/vite/bin/vite.js build)
    else
      echo "依赖安装后仍未找到构建工具，请手动运行 pnpm install && pnpm build。" >&2
      exit 1
    fi
  fi

  mkdir -p "$AGENT_DIR" "$LOG_DIR" 2>/dev/null || {
    echo "无法创建启动项或日志目录，请检查权限。" >&2
    exit 1
  }

  # 卸载旧版本（包括此前误装的“登录即启动服务”版本）。
  for label in "$LABEL" "$LEGACY_LABEL"; do
    if is_loaded "$label"; then
      /bin/launchctl bootout "$DOMAIN/$label" 2>/dev/null || true
    fi
  done
  if [ -f "$LEGACY_PLIST" ]; then rm -f "$LEGACY_PLIST" 2>/dev/null || true; fi
  sleep 0.4
  kill_our_listeners "$BACKEND_PORT" 3002 3001

  i=0
  while port_has_listener 3001 && [ "$i" -lt 30 ]; do
    sleep 0.1
    i=$((i + 1))
  done
  if port_has_listener 3001; then
    echo "端口 3001 仍被其他程序占用，无法安装。请先关闭占用程序后重试。" >&2
    /usr/sbin/lsof -nP -iTCP:3001 -sTCP:LISTEN >&2 2>/dev/null || true
    exit 1
  fi

  # 准备运行副本。macOS 不允许 launchd 后台任务直接读取 ~/Documents 中的项目。
  echo "准备运行副本：$RUNTIME_DIR"
  case "$RUNTIME_DIR" in
    "$HOME/Library/Application Support/ZhibanAI")
      if [ -d "$RUNTIME_DIR" ]; then rm -rf "$RUNTIME_DIR"; fi
      ;;
    *)
      echo "运行副本路径异常，已中止。" >&2
      exit 1
      ;;
  esac
  mkdir -p "$RUNTIME_DIR"
  for item in server scripts dist .cert node_modules package.json start.sh .env; do
    if [ -e "$PROJECT_ROOT/$item" ]; then
      /bin/cp -pR "$PROJECT_ROOT/$item" "$RUNTIME_DIR/" || {
        echo "复制 $item 失败。" >&2
        exit 1
      }
    fi
  done
  chmod 600 "$RUNTIME_DIR/.env" 2>/dev/null || true
  chmod 600 "$RUNTIME_DIR/.cert/localhost.key" 2>/dev/null || true

  echo "编译按需启动代理…"
  if ! cc -O2 -Wall -Wextra -o "$RUNTIME_DIR/launchd-proxy" "$RUNTIME_DIR/scripts/macos-launchd-proxy.c"; then
    echo "编译按需启动代理失败。" >&2
    exit 1
  fi
  chmod 755 "$RUNTIME_DIR/start.sh" "$RUNTIME_DIR/launchd-proxy"

  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>$RUNTIME_DIR/launchd-proxy</string>
		<string>$RUNTIME_DIR/start.sh</string>
	</array>
	<key>WorkingDirectory</key>
	<string>$RUNTIME_DIR</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
		<key>HOME</key>
		<string>$HOME</string>
		<key>LANG</key>
		<string>zh_CN.UTF-8</string>
		<key>DSH_NODE</key>
		<string>$NODE</string>
	</dict>
	<key>Sockets</key>
	<dict>
		<key>Listener</key>
		<dict>
			<key>SockNodeName</key>
			<string>localhost</string>
			<key>SockServiceName</key>
			<string>3001</string>
			<key>SockProtocol</key>
			<string>TCP</string>
			<key>SockType</key>
			<string>stream</string>
		</dict>
	</dict>
	<key>ThrottleInterval</key>
	<integer>5</integer>
	<key>StandardOutPath</key>
	<string>$LOG_DIR/on-demand.out.log</string>
	<key>StandardErrorPath</key>
	<string>$LOG_DIR/on-demand.err.log</string>
</dict>
</plist>
EOF
  chmod 644 "$PLIST"

  if ! /bin/launchctl bootstrap "$DOMAIN" "$PLIST" 2>/tmp/zhiban-ondemand.err; then
    echo "launchctl 加载失败：" >&2
    cat /tmp/zhiban-ondemand.err >&2 2>/dev/null || true
    exit 1
  fi
  rm -f /tmp/zhiban-ondemand.err
  /bin/launchctl enable "$DOMAIN/$LABEL" 2>/dev/null || true

  # 此时 launchd 已占用 localhost:3001 待命，但还没有运行 Node 后端。
  # 注意：launchd 自己持有的待命 socket 通常不会出现在普通用户的 lsof 输出中，
  # 因此这里用 launchctl 的 job 描述确认监听。
  i=0
  while ! /bin/launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -q 'service name = 3001' && [ "$i" -lt 30 ]; do
    sleep 0.1
    i=$((i + 1))
  done
  if ! /bin/launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -q 'service name = 3001'; then
    echo "launchd 没有按预期在 3001 端口待命，请查看日志：$LOG_DIR/on-demand.err.log" >&2
    exit 1
  fi

  # 用一个真实连接验证“连接到来才启动后端”。测试结束后让服务回到休眠等待状态。
  printf "验证按需唤醒：连接 https://localhost:3001（此时才会启动本地 Node 服务）"
  healthy=0
  i=0
  while [ "$i" -lt 80 ]; do
    if curl -sS --max-time 3 https://localhost:3001/api/health 2>/dev/null | grep -q '"ok":true'; then
      healthy=1
      break
    fi
    printf "."
    sleep 0.25
    i=$((i + 1))
  done
  printf "\n"
  if [ "$healthy" != "1" ]; then
    echo "按需唤醒测试失败。日志：" >&2
    tail -n 20 "$LOG_DIR/on-demand.err.log" 2>/dev/null >&2 || true
    tail -n 20 "$LOG_DIR/on-demand.out.log" 2>/dev/null >&2 || true
    exit 1
  fi

  # 结束本次测试唤起的进程，保留 launchd 的待命监听。
  /bin/launchctl kill SIGTERM "$DOMAIN/$LABEL" 2>/dev/null || true
  sleep 0.5
  kill_our_listeners "$BACKEND_PORT"

  echo "✓ 按需启动配置已安装并验证成功：$LABEL"
  echo "  登录 macOS 后不会运行 Node 服务，只在 localhost:3001 待命；"
  echo "  打开 Office 插件（或任何人访问 3001）时才会自动启动本地服务。"
  echo "  以后无需在终端执行 ./dev.sh。"
  echo "  状态：./on-demand-status.command    卸载：./uninstall-on-demand.command"
  echo "  运行副本：$RUNTIME_DIR"
  echo "  日志：$LOG_DIR/on-demand.out.log / on-demand.err.log"
  echo "  修改 .env、重新构建或修改清单后，再运行一次 ./install-on-demand.command 同步并重启。"
}

case "${1:-status}" in
  install) install ;;
  uninstall) uninstall ;;
  status) print_status ;;
  *)
    echo "用法：$0 install | uninstall | status" >&2
    exit 2
    ;;
esac
