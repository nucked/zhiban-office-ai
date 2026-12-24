import process from 'node:process';

import { ensureCertificates, PROJECT_ROOT } from './certs.mjs';
import { buildRuntimeEnv } from './env.mjs';

try {
  ensureCertificates({ quiet: true });
  const { env, demoFallback } = buildRuntimeEnv(PROJECT_ROOT, {
    PORT: process.env.PORT || '3001',
    HOST: process.env.HOST || '127.0.0.1',
  });
  Object.assign(process.env, env);
  if (demoFallback) {
    console.log('未找到 .env，也未设置 LLM_API_KEY：已自动启用演示模式（MOCK_LLM=1）。');
    console.log('要使用真实模型，请复制 .env.example 为 .env 并填写配置。');
  }
  await import('../server/index.mjs');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
