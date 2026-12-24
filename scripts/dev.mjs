import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';

import { ensureCertificates, PROJECT_ROOT } from './certs.mjs';
import { buildRuntimeEnv } from './env.mjs';

const API_PORT = '3002';

async function waitForApi(url, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch {
      // 服务还没监听，稍后重试。
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 150));
  }
  return false;
}

function spawnChild(label, command, args, env) {
  const child = spawn(command, args, {
    cwd: PROJECT_ROOT,
    env,
    stdio: 'inherit',
  });
  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    if (signal) return;
    if (code && code !== 0) {
      console.error(`[${label}] 进程退出，退出码 ${code}`);
      shutdown(code);
    }
  });
  return child;
}

let shuttingDown = false;
const children = [];

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 250).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

try {
  const { created } = ensureCertificates({ quiet: true });
  console.log('智办 AI · 开发模式');
  console.log(`  本地证书：${created ? '已新生成' : '已存在'}（若浏览器不信任，请运行 pnpm trust-cert）`);

  const { env, demoFallback, hasDotEnv } = buildRuntimeEnv(PROJECT_ROOT, {
    PORT: API_PORT,
    HOST: '127.0.0.1',
    API_PORT,
    HTTPS: '0',
  });
  if (demoFallback) {
    console.log('  未找到 .env：已自动启用演示模式（MOCK_LLM=1），无需 API Key 即可体验。');
  } else if (hasDotEnv) {
    console.log('  已加载 .env 配置。');
  }

  const api = spawnChild('api', process.execPath, ['server/index.mjs'], env);
  children.push(api);
  const apiReady = await waitForApi(`http://127.0.0.1:${API_PORT}/api/health`);
  if (!apiReady) {
    console.error('API 服务未能在预期时间内启动，请查看上方错误信息。');
    shutdown(1);
  } else {
    const viteBin = resolve(PROJECT_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!existsSync(viteBin)) throw new Error('找不到 vite，请先运行 pnpm install。');
    const web = spawnChild('web', process.execPath, [viteBin, '--host', 'localhost', '--port', '3001'], env);
    children.push(web);
    console.log('  任务窗格：https://localhost:3001');
    console.log('  API 服务：http://127.0.0.1:3002（由 /api 代理）');
    console.log('  在 Office 中使用前，请确认已运行 pnpm trust-cert 并已执行 pnpm sideload。');
    console.log('');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  shutdown(1);
}
