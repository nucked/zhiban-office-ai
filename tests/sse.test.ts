import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SseLineParser } from '../src/lib/sse.ts';

describe('SSE 行解析器', () => {
  it('处理跨 chunk 的半行与多个事件', () => {
    const parser = new SseLineParser();
    assert.deepEqual(parser.push('data: {"type":"delta","content":"你'), []);
    assert.deepEqual(parser.push('好"}\n\ndata: {"type":"delta","content":"！"}\n'), [
      { type: 'delta', content: '你好' },
      { type: 'delta', content: '！' },
    ]);
    assert.deepEqual(parser.push('data: {"type":"done","usage":{"total_tokens":12}}\n\n'), [
      { type: 'done', usage: { total_tokens: 12 } },
    ]);
    assert.deepEqual(parser.finish(), []);
  });

  it('支持 CRLF、[DONE]、错误事件并忽略未知行', () => {
    const parser = new SseLineParser();
    const events = parser.push(
      [
        ': keep-alive',
        'event: message',
        'data: {"type":"delta","content":"A"}',
        '',
        'data: not-json',
        '',
        'data: {"type":"error","message":"额度过期","code":"RATE_LIMIT"}',
        '',
        'data: [DONE]',
        '',
      ].join('\r\n'),
    );
    assert.deepEqual(events, [
      { type: 'delta', content: 'A' },
      { type: 'error', message: '额度过期', code: 'RATE_LIMIT' },
      { type: 'done' },
    ]);
  });

  it('finish 可处理没有结尾换行的最后一行', () => {
    const parser = new SseLineParser();
    assert.deepEqual(parser.push('data: {"type":"delta","content":"尾"}'), []);
    assert.deepEqual(parser.finish(), [{ type: 'delta', content: '尾' }]);
  });
});
