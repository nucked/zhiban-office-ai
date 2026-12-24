import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

import { PROJECT_ROOT } from './certs.mjs';

const MANIFEST = resolve(PROJECT_ROOT, 'manifest.xml');
const MANIFEST_FILE_NAME = 'ZhibanAI.manifest.xml';

const HOSTS = [
  { name: 'Word', container: 'com.microsoft.Word' },
  { name: 'Excel', container: 'com.microsoft.Excel' },
  { name: 'PowerPoint', container: 'com.microsoft.Powerpoint' },
];

if (process.platform !== 'darwin') {
  console.log('此脚本为 macOS 侧载助手。');
  console.log('Windows 请在 Office 的“插入 → 获取加载项 → 我的加载项 → 上传我的加载项”中选择 manifest.xml，或通过共享文件夹目录侧载。');
  console.log('详细步骤见 README.md。');
  process.exit(0);
}

if (!existsSync(MANIFEST)) {
  console.error('找不到 manifest.xml。');
  process.exit(1);
}

const remove = process.argv.includes('--remove');
const base = resolve(homedir(), 'Library', 'Containers');
const failed = [];

for (const host of HOSTS) {
  const wefDir = resolve(base, host.container, 'Data', 'Documents', 'wef');
  const target = resolve(wefDir, MANIFEST_FILE_NAME);
  // 固定目录 + 固定文件名，避免任何动态路径误删其他文件。
  if (!wefDir.startsWith(resolve(base, host.container, 'Data', 'Documents') + '/')) {
    console.error(`跳过异常的目录：${wefDir}`);
    continue;
  }
  if (remove) {
    if (existsSync(target)) {
      rmSync(target, { force: true });
      console.log(`已移除 ${host.name} 的侧载清单`);
    }
    continue;
  }
  if (!existsSync(resolve(base, host.container, 'Data', 'Documents'))) {
    console.log(`跳过 ${host.name}：未找到 Office 容器（可能尚未安装或首次启动）。`);
    continue;
  }
  try {
    mkdirSync(wefDir, { recursive: true });
    copyFileSync(MANIFEST, target);
    console.log(`已侧载到 ${host.name}`);
  } catch (error) {
    console.error(`写入 ${host.name} 失败：${error instanceof Error ? error.message : String(error)}`);
    failed.push(host.name);
    process.exitCode = 1;
  }
}

if (remove) {
  if (failed.length === 0) {
    console.log('完成。重新启动对应的 Office 应用即可卸载侧载的插件。');
  } else {
    console.error(`移除未完成：${failed.join('、')} 无权限访问。请给终端开启“完全磁盘访问权限”后重试。`);
  }
} else if (failed.length > 0) {
  console.error('');
  console.error(`侧载未完成：无法写入 ${failed.join('、')}。这是 macOS 的隐私保护限制，不是文件损坏。`);
  console.error('请二选一：');
  console.error('  1) 在项目目录运行 ./sideload-finder.command —— 通过访达复制清单，不需要终端完全磁盘访问权限；');
  console.error('  2) 打开 系统设置 → 隐私与安全性 → 完全磁盘访问权限，为“终端”开启权限，完全退出并重开终端后再运行 ./sideload.sh。');
  console.error('完成后请用 Cmd+Q 完全退出并重新打开 Excel / Word / PowerPoint。');
} else {
  console.log('完成。请用 Cmd+Q 完全退出并重新打开 Word / Excel / PowerPoint，');
  console.log('然后在「开始」选项卡最右侧的「加载项」中选择“智办 AI”，或直接点击“打开智办 AI”。');
  console.log('使用前请保持 ./dev.sh（或 ./start.sh）在运行；卸载请运行 ./sideload.sh --remove。');
}
