export type SseEvent =
  | { type: 'delta'; content: string }
  | { type: 'done'; usage?: unknown }
  | { type: 'error'; message: string; code?: string };

function normalizeEvent(payload: unknown): SseEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = payload as Record<string, unknown>;
  if (data.type === 'delta' && typeof data.content === 'string') {
    return { type: 'delta', content: data.content };
  }
  if (data.type === 'done') {
    return { type: 'done', usage: data.usage };
  }
  if (data.type === 'error') {
    return {
      type: 'error',
      message: typeof data.message === 'string' ? data.message : '生成回答失败，请重试。',
      code: typeof data.code === 'string' ? data.code : undefined,
    };
  }
  return null;
}

/**
 * 解析 data-only SSE 响应。一次 push 可以包含多行，也可以只是半行；
 * 未消费完的片段会在下一次 push 时续上。
 */
export class SseLineParser {
  private buffer = '';

  push(chunk: string): SseEvent[] {
    this.buffer += chunk;
    return this.drain(false);
  }

  finish(): SseEvent[] {
    return this.drain(true);
  }

  private drain(flush: boolean): SseEvent[] {
    const events: SseEvent[] = [];
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex >= 0) {
      const line = this.buffer.slice(0, newlineIndex).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newlineIndex + 1);
      this.consumeLine(line, events);
      newlineIndex = this.buffer.indexOf('\n');
    }
    if (flush && this.buffer.trim()) {
      this.consumeLine(this.buffer.replace(/\r$/, ''), events);
      this.buffer = '';
    }
    return events;
  }

  private consumeLine(line: string, events: SseEvent[]): void {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data) return;
    if (data === '[DONE]') {
      events.push({ type: 'done' });
      return;
    }
    try {
      const event = normalizeEvent(JSON.parse(data));
      if (event) events.push(event);
    } catch {
      // 忽略无法解析的保活行或未知事件，避免中断正常的流。
    }
  }
}
