import 'dotenv/config';

/** 请求与上下文限制集中在这里，前后端共用同一组语义。 */
export const LIMITS = Object.freeze({
  contextChars: 24_000,
  messageChars: 16_000,
  totalMessageChars: 60_000,
  maxMessages: 20,
  maxModelNameChars: 120,
  maxApiKeyChars: 512,
  maxBaseUrlChars: 2048,
  maxBodyBytes: 120_000,
  maxChatBodyBytes: 14 * 1024 * 1024,
  maxImages: 4,
  maxImageBytes: 3 * 1024 * 1024,
  maxImagesTotalBytes: 8 * 1024 * 1024,
});

function toPositiveInt(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function toNumber(value, fallback, { min, max }) {
  const parsed = Number.parseFloat(String(value ?? ''));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

/** 仅当显式配置 enabled / disabled 时才向上游发送 thinking 参数。 */
function toThinkingMode(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  return normalized === 'enabled' || normalized === 'disabled' ? normalized : '';
}

/**
 * 规范化 OpenAI 兼容服务地址。既支持 https://host/v1，也支持直接填写
 * .../chat/completions 的完整地址。
 */
export function normalizeBaseUrl(value, label = 'LLM_BASE_URL') {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error(`${label} 不能为空`);
  if (raw.length > LIMITS.maxBaseUrlChars) {
    throw new Error(`${label} 不能超过 ${LIMITS.maxBaseUrlChars} 个字符`);
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} 必须是有效的 http(s) 地址`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${label} 只支持 http 或 https 地址`);
  }
  if (url.username || url.password) {
    throw new Error(`${label} 不应包含用户名或密码`);
  }
  if (url.search || url.hash) {
    throw new Error(`${label} 不应包含查询参数或 # 片段`);
  }
  return url.toString().replace(/\/+$/, '');
}

export function chatCompletionsUrl(baseUrl) {
  const normalized = normalizeBaseUrl(baseUrl);
  return normalized.endsWith('/chat/completions')
    ? normalized
    : `${normalized}/chat/completions`;
}

/** 由 Base URL 推导 OpenAI 兼容的 /models 列表地址。 */
export function modelsUrl(baseUrl) {
  const normalized = normalizeBaseUrl(baseUrl);
  const root = normalized.endsWith('/chat/completions')
    ? normalized.slice(0, -'/chat/completions'.length)
    : normalized;
  return `${root}/models`;
}

export function readConfig(env = process.env) {
  const baseUrl = normalizeBaseUrl(env.LLM_BASE_URL?.trim() || 'https://api.deepseek.com');
  return {
    port: toPositiveInt(env.PORT, 3001, { min: 1, max: 65_535 }),
    host: env.HOST?.trim() || '127.0.0.1',
    llmBaseUrl: baseUrl,
    llmModel: (env.LLM_MODEL?.trim() || 'deepseek-chat').slice(0, LIMITS.maxModelNameChars),
    llmApiKey: env.LLM_API_KEY?.trim() || '',
    mock: env.MOCK_LLM === '1' || env.MOCK_LLM === 'true',
    mockDelayMs: toPositiveInt(env.MOCK_DELAY_MS, 24, { min: 0, max: 1_000 }),
    temperature: toNumber(env.LLM_TEMPERATURE, 0.3, { min: 0, max: 2 }),
    maxTokens: toPositiveInt(env.LLM_MAX_TOKENS, 4096, { min: 64, max: 16_384 }),
    timeoutMs: toPositiveInt(env.LLM_TIMEOUT_MS, 180_000, { min: 5_000, max: 600_000 }),
    includeUsage: env.LLM_INCLUDE_USAGE === '1' || env.LLM_INCLUDE_USAGE === 'true',
    thinking: toThinkingMode(env.LLM_THINKING),
  };
}

/** 只向浏览器暴露无损配置。API Key 永远不离开服务端。 */
export function publicConfig(config) {
  return {
    defaultModel: config.llmModel,
    baseUrl: config.llmBaseUrl,
    serverKeyConfigured: Boolean(config.llmApiKey),
    mock: config.mock,
    limits: {
      contextChars: LIMITS.contextChars,
      messageChars: LIMITS.messageChars,
      baseUrlChars: LIMITS.maxBaseUrlChars,
    },
  };
}
