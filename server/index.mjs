import { existsSync, readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.mjs';
import { readConfig } from './config.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const config = readConfig();
const app = createApp({ config });

const keyPath = resolve(root, '.cert', 'localhost.key');
const certPath = resolve(root, '.cert', 'localhost.crt');
// 开发模式下 Vite 在 3001 终止 HTTPS，内部 API 通过回环 HTTP 提供（HTTPS=0）。
const useHttps = process.env.HTTPS !== '0' && existsSync(keyPath) && existsSync(certPath);

const server = useHttps
  ? createHttpsServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, app)
  : createHttpServer(app);

server.listen(config.port, config.host, () => {
  const scheme = useHttps ? 'https' : 'http';
  const displayHost = config.host === '127.0.0.1' || config.host === 'localhost' ? 'localhost' : config.host;
  const url = `${scheme}://${displayHost}:${config.port}`;
  console.log(`\n  智办 AI 服务已启动：${url}`);
  console.log(`  模型服务：${config.llmBaseUrl}`);
  console.log(`  模式：${config.mock ? '演示模式（未调用真实模型）' : '真实模型代理'}${config.llmApiKey ? ' · 服务端密钥已配置' : ' · 等待浏览器 BYOK'}`);
  if (!useHttps && process.env.HTTPS !== '0') {
    console.log('  提示：未找到 .cert 证书，当前为 HTTP。Office 任务窗格需要 HTTPS，请运行 pnpm certs。');
  }
  console.log('');
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
