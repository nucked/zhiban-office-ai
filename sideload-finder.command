#!/bin/sh
# 智办 AI · 通过访达（Finder）侧载
# 当 ./sideload.sh 报 EPERM（没有完全磁盘访问权限）时使用这个脚本。
# 首次运行 macOS 可能询问“终端想要控制访达”，请点击“好/允许”。
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$SCRIPT_DIR"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "这个脚本只适用于 macOS。其他系统请在 Office 中使用“上传我的加载项”。" >&2
  exit 1
fi
if [ ! -f manifest.xml ]; then
  echo "找不到 manifest.xml。" >&2
  exit 1
fi

echo "即将通过访达把清单复制到 Word / Excel / PowerPoint。"
echo "如果 macOS 询问“终端”想要控制“访达”，请点击“好”。"
echo ""

if /usr/bin/osascript "$SCRIPT_DIR/scripts/sideload-via-finder.applescript" "$SCRIPT_DIR/manifest.xml"; then
  echo ""
  echo "接下来请按 Cmd+Q 完全退出并重新打开 Excel（或 Word / PowerPoint），"
  echo "然后在「开始」选项卡最右侧点击「加载项」，选择“智办 AI”。"
  echo "保持运行 ./dev.sh 的窗口不要关闭。"
else
  echo ""
  echo "访达侧载失败。请改用“完全磁盘访问权限”方式："
  echo "系统设置 → 隐私与安全性 → 完全磁盘访问权限 → 为“终端”开启权限，"
  echo "完全退出并重开终端，再运行 ./sideload.sh。"
  exit 1
fi
