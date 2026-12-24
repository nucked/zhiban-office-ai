import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checkBaseUrlInput, resolveBaseUrl } from '../src/lib/url.ts';

describe('设置面板 Base URL 校验', () => {
  it('空值表示跟随服务端默认', () => {
    assert.deepEqual(checkBaseUrlInput('   '), { ok: true, value: '' });
    assert.equal(resolveBaseUrl('', 'https://api.deepseek.com'), 'https://api.deepseek.com');
  });

  it('接受并规范化常见 OpenAI 兼容地址', () => {
    assert.deepEqual(checkBaseUrlInput(' https://api.openai.com/v1/ '), {
      ok: true,
      value: 'https://api.openai.com/v1',
    });
    assert.deepEqual(checkBaseUrlInput('http://127.0.0.1:11434/v1'), {
      ok: true,
      value: 'http://127.0.0.1:11434/v1',
    });
    assert.deepEqual(
      checkBaseUrlInput('https://gateway.example.com/openai/chat/completions/'),
      { ok: true, value: 'https://gateway.example.com/openai/chat/completions' },
    );
  });

  it('拒绝无效协议、嵌入凭据、查询参数与过长地址', () => {
    for (const [input, pattern] of [
      ['ftp://example.com/v1', /http/],
      ['javascript:alert(1)', /http/],
      ['https://user:pass@example.com/v1', /用户名或密码/],
      ['https://example.com/v1?x=1', /查询参数/],
      ['https://example.com/v1#frag', /查询参数/],
      ['not a url', /有效/],
      [`https://example.com/${'a'.repeat(2050)}`, /2048/],
    ] as const) {
      const result = checkBaseUrlInput(input);
      assert.equal(result.ok, false, `应拒绝 ${input}`);
      if (!result.ok) assert.match(result.message, pattern);
    }
  });

  it('自定义地址优先于服务端默认地址', () => {
    assert.equal(
      resolveBaseUrl('https://api.openai.com/v1', 'https://api.deepseek.com'),
      'https://api.openai.com/v1',
    );
  });
});
