import type { DocContext, Host, ServerConfig } from '../types';
import { SseLineParser } from './sse';

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = 'UNKNOWN_ERROR', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function readErrorResponse(response: Response): Promise<ApiError> {
  let code = 'HTTP_ERROR';
  let message = `请求失败（HTTP ${response.status}）`;
  try {
    const payload = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof payload?.error?.code === 'string') code = payload.error.code;
    if (typeof payload?.error?.message === 'string') message = payload.error.message;
  } catch {
    // 保留默认错误信息
  }
  return new ApiError(message, code, response.status);
}

export async function fetchServerConfig(): Promise<ServerConfig> {
  let response: Response;
  try {
    response = await fetch('/api/config', { headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError('无法连接智办 AI 服务，请确认本地服务已启动。', 'NETWORK_ERROR');
  }
  if (!response.ok) throw await readErrorResponse(response);
  return (await response.json()) as ServerConfig;
}

export interface FetchModelsInput {
  baseUrl: string;
  apiKey: string;
  signal?: AbortSignal;
}

/** 通过本地服务代理调用上游 /models，返回可选的模型名称列表。 */
export async function fetchAvailableModels({
  baseUrl,
  apiKey,
  signal,
}: FetchModelsInput): Promise<string[]> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey.trim()) headers['X-LLM-API-Key'] = apiKey.trim();

  let response: Response;
  try {
    response = await fetch('/api/models', {
      method: 'POST',
      headers,
      body: JSON.stringify({ baseUrl: baseUrl.trim() || undefined }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('无法连接智办 AI 服务，请检查本地服务是否正在运行。', 'NETWORK_ERROR');
  }
  if (!response.ok) throw await readErrorResponse(response);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('服务返回了无法解析的模型列表。', 'INVALID_MODELS_RESPONSE');
  }
  const models = (payload as { models?: unknown })?.models;
  if (!Array.isArray(models)) {
    throw new ApiError('服务返回了无法解析的模型列表。', 'INVALID_MODELS_RESPONSE');
  }
  return models.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export interface StreamChatInput {
  host: Host;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  context: DocContext | null;
  model: string;
  baseUrl: string;
  apiKey: string;
  signal: AbortSignal;
  images?: string[];
  onDelta: (content: string) => void;
}

export async function streamChat({
  host,
  messages,
  context,
  model,
  baseUrl,
  apiKey,
  signal,
  images = [],
  onDelta,
}: StreamChatInput): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey.trim()) headers['X-LLM-API-Key'] = apiKey.trim();

  const body = {
    host,
    messages,
    model: model.trim() || undefined,
    baseUrl: baseUrl.trim() || undefined,
    context:
      context && context.text.trim()
        ? { kind: context.kind, title: context.title, text: context.text }
        : undefined,
    images: images.length > 0 ? images : undefined,
  };

  let response: Response;
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiError('无法连接智办 AI 服务，请检查服务是否正在运行。', 'NETWORK_ERROR');
  }

  if (!response.ok) throw await readErrorResponse(response);
  if (!response.body) throw new ApiError('服务没有返回可读取的响应流。', 'NO_RESPONSE_BODY');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseLineParser();
  let sawDone = false;

  const consume = (events: ReturnType<SseLineParser['push']>) => {
    for (const event of events) {
      if (event.type === 'delta') {
        onDelta(event.content);
      } else if (event.type === 'error') {
        throw new ApiError(event.message, event.code || 'STREAM_ERROR', 502);
      } else if (event.type === 'done') {
        sawDone = true;
      }
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      consume(parser.push(decoder.decode(value, { stream: true })));
    }
    consume(parser.push(decoder.decode()));
    consume(parser.finish());
    if (!sawDone) {
      throw new ApiError('模型响应意外中断，请重试。', 'STREAM_INTERRUPTED', 0);
    }
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof ApiError) throw error;
    throw new ApiError('读取模型响应时连接中断，请重试。', 'STREAM_INTERRUPTED');
  } finally {
    reader.releaseLock();
  }
}
