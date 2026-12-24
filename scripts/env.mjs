import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 未准备 .env 且未提供任何密钥时，默认启用演示模式，让项目可以零配置启动。
 * 一旦存在 .env，就完全尊重其中的配置。
 */
export function buildRuntimeEnv(root, overrides = {}) {
  const env = { ...process.env, ...overrides };
  const hasDotEnv = existsSync(resolve(root, '.env'));
  const hasExplicitMode = process.env.MOCK_LLM !== undefined || hasDotEnv || Boolean(process.env.LLM_API_KEY);
  const demoFallback = !hasExplicitMode;
  if (demoFallback) env.MOCK_LLM = '1';
  return { env, demoFallback, hasDotEnv };
}
