import { chatCompletionsUrl, modelsUrl } from './config.mjs';
import { RequestError } from './validation.mjs';

const STATUS_HINTS = Object.freeze({
  400: '模型服务拒绝了请求参数',
  401: 'API Key 无效或已过期，请在设置中检查密钥',
  403: '当前密钥没有访问该模型的权限',
  404: '模型或接口地址不存在，请检查 LLM_BASE_URL 与模型名称',
  408: '模型服务处理超时',
  413: '请求内容过长',
  422: '模型服务无法处理该请求',
  429: '请求过于频繁或账户额度不足，请稍后重试',
  500: '模型服务内部错误',
  502: '模型服务网关异常',
  503: '模型服务暂时不可用',
  504: '模型服务响应超时',
});

function compact(value, max = 220) {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** 从不透明的上游错误体中提取一小段可读信息，便于用户定位配置问题。 */
export function upstreamErrorMessage(status, rawBody) {
  let detail = '';
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      const candidate = parsed?.error?.message ?? parsed?.message ?? parsed?.error;
      if (typeof candidate === 'string') detail = compact(candidate);
    } catch {
      const head = rawBody.slice(0, 500);
      if (/^[\x20-\x7E\u4e00-\u9fff]*$/.test(head) && !/[<>]/.test(head)) {
        detail = compact(head);
      }
    }
  }
  const hint = STATUS_HINTS[status] || '模型服务返回了错误';
  return detail ? `${hint}（${status}）：${detail}` : `${hint}（${status}）。`;
}

/** 兼容字符串、数组和多模态内容块。 */
export function extractContent(payload) {
  const choice = payload?.choices?.[0];
  const content = choice?.delta?.content ?? choice?.message?.content ?? choice?.text;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        return typeof part?.text === 'string' ? part.text : '';
      })
      .join('');
  }
  return '';
}

export function extractUsage(payload) {
  const usage = payload?.usage;
  if (!usage || typeof usage !== 'object') return undefined;
  const result = {};
  for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
    if (Number.isFinite(usage[key])) result[key] = usage[key];
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * 从不同风格的 /models 响应中提取模型 id：
 * - OpenAI 标准 { data: [{ id }] }
 * - 部分网关 { models: [{ id | name }] }
 * - 少数服务直接返回数组或字符串数组
 * 结果去重、过滤空值并按字母排序。
 */
export function extractModelIds(payload) {
  let list;
  if (Array.isArray(payload)) list = payload;
  else if (Array.isArray(payload?.data)) list = payload.data;
  else if (Array.isArray(payload?.models)) list = payload.models;
  else return [];

  const ids = new Set();
  for (const item of list) {
    let id = '';
    if (typeof item === 'string') id = item;
    else if (item && typeof item === 'object') {
      if (typeof item.id === 'string') id = item.id;
      else if (typeof item.name === 'string') id = item.name;
      else if (typeof item.model === 'string') id = item.model;
    }
    id = id.trim();
    if (id && id.length <= 200) ids.add(id);
    if (ids.size >= 1000) break;
  }
  return [...ids].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

/** 通过 OpenAI 兼容的 GET /models 获取可用模型列表。 */
export async function fetchAvailableModels({ config, apiKey, baseUrl, signal }) {
  const headers = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let response;
  try {
    response = await fetch(modelsUrl(baseUrl || config.llmBaseUrl), { headers, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new RequestError(
      'MODELS_UNREACHABLE',
      '无法连接模型服务以获取可用模型，请检查 Base URL、网络连接或本地服务是否已启动。',
      502,
    );
  }

  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    const status = response.status;
    const code =
      status === 401 || status === 403
        ? 'MODELS_AUTH'
        : status === 404
          ? 'MODELS_NOT_FOUND'
          : status === 429
            ? 'MODELS_RATE_LIMIT'
            : 'MODELS_ERROR';
    const clientStatus = [400, 401, 403, 404, 429].includes(status) ? status : 502;
    throw new RequestError(
      code,
      `无法获取可用模型：${upstreamErrorMessage(status, rawBody)}`,
      clientStatus,
      { upstreamStatus: status },
    );
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new RequestError(
      'MODELS_INVALID_RESPONSE',
      '模型服务返回的模型列表不是有效的 JSON，请检查 Base URL 是否指向 OpenAI 兼容服务。',
      502,
    );
  }
  if (payload?.error) {
    throw new RequestError('MODELS_ERROR', `模型服务返回错误：${errorFromPayload(payload)}`, 502);
  }
  return { models: extractModelIds(payload) };
}

function errorFromPayload(payload) {
  const candidate = payload?.error?.message ?? payload?.message;
  return typeof candidate === 'string' && candidate ? compact(candidate) : '上游模型服务返回了流式错误';
}

/**
 * 在开始向浏览器写 SSE 之前拿到上游响应，这样鉴权、限流、参数错误等
 * 仍能返回正常的 HTTP 错误 JSON，而不是伪装成 200 的未知失败。
 */
export async function openUpstreamStream({ config, apiKey, model, messages, signal, baseUrl }) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream, application/json',
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const body = {
    model,
    messages,
    stream: true,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
  };
  if (config.includeUsage) body.stream_options = { include_usage: true };
  if (config.thinking) body.thinking = { type: config.thinking };

  let response;
  try {
    response = await fetch(chatCompletionsUrl(baseUrl || config.llmBaseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new RequestError(
      'UPSTREAM_UNREACHABLE',
      '无法连接模型服务，请检查 Base URL（或服务端 LLM_BASE_URL）、网络连接或本地服务是否已启动。',
      502,
    );
  }

  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    const status = response.status;
    const code =
      status === 401
        ? 'UPSTREAM_AUTH'
        : status === 429
          ? 'UPSTREAM_RATE_LIMIT'
          : status === 404
            ? 'UPSTREAM_NOT_FOUND'
            : 'UPSTREAM_ERROR';
    const clientStatus = [400, 401, 403, 404, 429].includes(status) ? status : 502;
    throw new RequestError(code, upstreamErrorMessage(status, rawBody), clientStatus, {
      upstreamStatus: status,
    });
  }
  return response;
}

/**
 * 把上游的 OpenAI 风格 SSE 转换成插件自己的精简事件：
 * { type: "delta", content }。
 * 同时兼容少数“忽略 stream 参数直接返回 JSON”的兼容服务。
 * 返回 { usage, finishReason, contentChars, reasoningChars } 供调用方判断
 * 是否发生了“只有思考、没有正文”的空回答。
 */
export async function relayUpstreamResponse(response, send) {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  let finishReason = null;
  let contentChars = 0;
  let reasoningChars = 0;
  const emitContent = (content) => {
    if (!content) return;
    contentChars += content.length;
    send({ type: 'delta', content });
  };

  if (!contentType.includes('text/event-stream')) {
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new RequestError('UPSTREAM_BAD_RESPONSE', '模型服务返回了无法解析的响应。', 502);
    }
    if (payload?.error) {
      throw new RequestError('UPSTREAM_ERROR', errorFromPayload(payload), 502);
    }
    const choice = payload?.choices?.[0];
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    if (typeof choice?.message?.reasoning_content === 'string') {
      reasoningChars += choice.message.reasoning_content.length;
    }
    emitContent(extractContent(payload));
    return { usage: extractUsage(payload), finishReason, contentChars, reasoningChars };
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new RequestError('UPSTREAM_BAD_RESPONSE', '模型服务没有返回可读取的响应流。', 502);
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let usage;
  let finished = false;

  const consumeLine = (rawLine) => {
    const line = rawLine.replace(/\r$/, '');
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data) return;
    if (data === '[DONE]') {
      finished = true;
      return;
    }
    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      return;
    }
    if (payload?.error) {
      throw new RequestError('UPSTREAM_ERROR', errorFromPayload(payload), 502);
    }
    const nextUsage = extractUsage(payload);
    if (nextUsage) usage = nextUsage;
    const choice = payload?.choices?.[0];
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    const delta = choice?.delta;
    if (typeof delta?.reasoning_content === 'string') reasoningChars += delta.reasoning_content.length;
    emitContent(extractContent(payload));
  };

  try {
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex;
      while (!finished && (newlineIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        consumeLine(line);
      }
    }
    buffer += decoder.decode();
    if (!finished) {
      for (const line of buffer.split('\n')) consumeLine(line);
    }
  } finally {
    reader.releaseLock();
  }

  return { usage, finishReason, contentChars, reasoningChars };
}
