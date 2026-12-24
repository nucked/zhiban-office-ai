#!/bin/sh
# 智办 AI · 停止由本项目 dev.sh / start.sh 启动的本地服务
# 按需启动模式下，只结束本轮已唤起的后台进程；launchd 仍会待命，
# 下次打开 Office 插件时自动启动。只动本项目目录/运行副本内的进程。
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SCRIPT_DIR=$(cd "$SCRIPT_DIR" && pwd -P)

LAUNCH_LABEL="com.zhiban.office-ai.on-demand"
LAUNCH_DOMAIN="gui/$(id -u)"
RUNTIME_DIR="$HOME/Library/Application Support/ZhibanAI"
stopped_via_launchd=0
if /bin/launchctl print "$LAUNCH_DOMAIN/$LAUNCH_LABEL" >/dev/null 2>&1; then
  echo "检测到按需启动配置，正在停止本轮正在运行的本地服务（launchd 会继续待命，下次打开插件仍会自动启动）…"
  /bin/launchctl kill SIGTERM "$LAUNCH_DOMAIN/$LAUNCH_LABEL" 2>/dev/null || true
  stopped_via_launchd=1
  sleep 0.4
fi

pids=""

collect_from_port() {
  port=$1
  for pid in $(/usr/sbin/lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true); do
    cwd=$(/usr/sbin/lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
    case "$cwd" in
      "$SCRIPT_DIR"|"$SCRIPT_DIR"/*|"$RUNTIME_DIR"|"$RUNTIME_DIR"/*)
        case " $pids " in *" $pid "*) ;; *) pids="$pids $pid" ;; esac
        ;;
    esac
  done
}

collect_from_port 3001
collect_from_port 3002
collect_from_port 39870

for pid in $(pgrep -f 'scripts/(dev|start)\.mjs' 2>/dev/null || true); do
  cwd=$(/usr/sbin/lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
  case "$cwd" in
    "$SCRIPT_DIR"|"$SCRIPT_DIR"/*|"$RUNTIME_DIR"|"$RUNTIME_DIR"/*)
      case " $pids " in *" $pid "*) ;; *) pids="$pids $pid" ;; esac
      ;;
  esac
done

if [ -z "$pids" ]; then
  if [ "$stopped_via_launchd" = "1" ]; then
    echo "已停止本轮后台服务；按需启动配置仍在待命，下次打开 Office 插件会自动启动。"
  else
    echo "智办 AI 本地服务没有在运行（端口 3001 / 3002 / 39870 上没有本项目进程）。"
  fi
  exit 0
fi

echo "正在停止智办 AI 本地服务（PID:${pids}）…"
for pid in $pids; do
  kill -TERM "$pid" 2>/dev/null || true
done

# 等待子进程优雅退出（最多 3 秒）
i=0
while [ "$i" -lt 30 ]; do
  alive=""
  for pid in $pids; do
    if kill -0 "$pid" 2>/dev/null; then alive="$alive $pid"; fi
  done
  if [ -z "$alive" ]; then break; fi
  sleep 0.1
  i=$((i + 1))
done

for pid in $pids; do
  if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null || true; fi
done

if [ "$stopped_via_launchd" = "1" ]; then
  echo "已停止本轮后台服务；按需启动配置仍在待命，下次打开 Office 插件会自动启动。"
else
  echo "已停止。终端里原本运行 ./dev.sh 或 ./start.sh 的窗口现在会退出或可以关闭。"
  echo "重新启动：./dev.sh   （或 ./start.sh）"
fi
