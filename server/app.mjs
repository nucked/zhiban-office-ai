import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LIMITS, publicConfig, readConfig } from './config.mjs';
import { buildMockReply } from './mock.mjs';
import { buildChatMessages } from './prompts.mjs';
import { fetchAvailableModels, openUpstreamStream, relayUpstreamResponse } from './upstream.mjs';
import {
  RequestError,
  validateApiKey,
  validateChatRequest,
  validateModelsRequest,
} from './validation.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DIST_DIR = resolve(here, '..', 'dist');

function sseHeaders(res) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function writeEvent(res, event) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

/** 以极小的分片模拟打字机，延迟为 0 时用于自动化测试。 */
export async function streamMockText(reply, delayMs, send, signal) {
  const characters = Array.from(reply);
  const chunkSize = 10;
  for (let index = 0; index < characters.length; index += chunkSize) {
    if (signal?.aborted) return;
    send({ type: 'delta', content: characters.slice(index, index + chunkSize).join('') });
    if (delayMs > 0) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs));
    }
  }
}

export function createApp({ config = readConfig(), distDir = DEFAULT_DIST_DIR } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  const smallJson = express.json({ limit: LIMITS.maxBodyBytes, type: ['application/json'] });
  const chatJson = express.json({ limit: LIMITS.maxChatBodyBytes, type: ['application/json'] });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mock: config.mock });
  });

  app.get('/api/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(publicConfig(config));
  });

  app.post('/api/models', smallJson, async (req, res, next) => {
    try {
      if (config.mock) {
        throw new RequestError(
          'MOCK_MODE',
          '当前服务端处于演示模式，不会请求真实模型，无法获取可用模型。请在 .env 中把 MOCK_LLM 设为 0 并重启服务。',
          400,
        );
      }
      const { baseUrl } = validateModelsRequest(req.body);
      const apiKey = validateApiKey(req.get('x-llm-api-key')) || config.llmApiKey;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(new Error('MODELS_TIMEOUT')), 20_000);
      try {
        const { models } = await fetchAvailableModels({
          config,
          apiKey,
          baseUrl,
          signal: controller.signal,
        });
        res.json({ models });
      } catch (error) {
        if (controller.signal.aborted) {
          throw new RequestError(
            'MODELS_TIMEOUT',
            '获取可用模型超时，请检查 Base URL 与网络连接后重试。',
            504,
          );
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/chat', chatJson, async (req, res, next) => {
    let abortController;
    let timeout;
    let timedOut = false;
    let startedSse = false;

    try {
      const payload = validateChatRequest(req.body);
      const browserKey = validateApiKey(req.get('x-llm-api-key'));
      const apiKey = browserKey || config.llmApiKey;
      if (!config.mock && !apiKey) {
        throw new RequestError(
          'MISSING_API_KEY',
          '尚未配置模型密钥。请在任务窗格右上角设置中填写 API Key，或在服务端 .env 中配置 LLM_API_KEY。',
          400,
        );
      }

      const displayModel = payload.model || config.llmModel;
      abortController = new AbortController();
      timeout = setTimeout(() => {
        timedOut = true;
        abortController.abort(new Error('UPSTREAM_TIMEOUT'));
      }, config.timeoutMs);
      res.on('close', () => {
        if (!res.writableEnded) abortController.abort(new Error('CLIENT_CLOSED'));
      });

      const send = (event) => writeEvent(res, event);
      let usage;
      let finishReason = null;

      if (config.mock) {
        sseHeaders(res);
        startedSse = true;
        const reply = buildMockReply(payload);
        await streamMockText(reply, config.mockDelayMs, send, abortController.signal);
      } else {
        const upstreamMessages = buildChatMessages(payload);
        const upstream = await openUpstreamStream({
          config,
          apiKey,
          model: displayModel,
          messages: upstreamMessages,
          signal: abortController.signal,
          baseUrl: payload.baseUrl,
        });
        sseHeaders(res);
        startedSse = true;
        const relayed = await relayUpstreamResponse(upstream, send);
        usage = relayed.usage;
        finishReason = relayed.finishReason;
        if (relayed.contentChars === 0) {
          const truncated = relayed.finishReason === 'length';
          const code = truncated ? 'MODEL_OUTPUT_TRUNCATED' : 'EMPTY_MODEL_RESPONSE';
          const message = truncated
            ? `模型在思考阶段用完了全部输出额度（finish_reason=length${relayed.reasoningChars > 0 ? `，推理内容约 ${relayed.reasoningChars} 字符` : ''}），还没有开始正式回答。请在服务端 .env 中设置 LLM_THINKING=disabled，或增大 LLM_MAX_TOKENS 后重启服务再重试。`
            : '模型没有返回可显示的回答，请重试；如果反复出现，请检查模型名称、Base URL 与输出额度设置。';
          send({ type: 'error', code, message });
          if (!res.destroyed) res.end();
          return;
        }
      }

      if (!res.destroyed) {
        send({ type: 'done', usage: usage ?? null, finishReason: finishReason ?? null });
        res.end();
      }
    } catch (error) {
      let normalized = error;
      if (timedOut) {
        normalized = new RequestError(
          'UPSTREAM_TIMEOUT',
          '模型响应超时。请稍后重试，或检查模型服务状态和 LLM_TIMEOUT_MS 配置。',
          504,
        );
      }
      if (res.destroyed) return;

      if (startedSse || res.headersSent) {
        const message =
          normalized instanceof RequestError ? normalized.message : '生成回答时发生错误，请稍后重试。';
        const code = normalized instanceof RequestError ? normalized.code : 'INTERNAL_ERROR';
        writeEvent(res, { type: 'error', code, message });
        res.end();
        return;
      }
      next(normalized);
    } finally {
      clearTimeout(timeout);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
  });

  if (existsSync(join(distDir, 'index.html'))) {
    app.use(
      express.static(distDir, {
        fallthrough: true,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(join(distDir, 'assets'))) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
  } else {
    app.get('/', (_req, res) => {
      res
        .status(503)
        .type('text/plain; charset=utf-8')
        .send('前端尚未构建。请先在项目目录运行 pnpm build，或运行 pnpm dev 启动开发模式。');
    });
  }

  // 统一错误出口：只返回稳定错误码和可读信息，不输出请求体、请求头或密钥。
  app.use((error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof RequestError) {
      res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.extra ? { details: error.extra } : {}),
        },
      });
      return;
    }
    if (error?.type === 'entity.too.large' || error?.status === 413) {
      res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: '请求内容过大，请缩短文档上下文、减少图片或对话后重试。',
        },
      });
      return;
    }
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: { code: 'INVALID_JSON', message: '请求体不是有效的 JSON。' } });
      return;
    }
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: '服务内部错误，请稍后重试。' },
    });
  });

  return app;
}
