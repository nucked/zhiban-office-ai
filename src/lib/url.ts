/**
 * 校验设置面板中的 Base URL。空值表示“使用服务端默认地址”，返回空字符串。
 * 规则与服务端 normalizeBaseUrl 保持一致，尽量在保存前给用户明确提示。
 */
export function checkBaseUrlInput(
  input: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const raw = input.trim();
  if (!raw) return { ok: true, value: '' };
  if (raw.length > 2048) return { ok: false, message: 'Base URL 不能超过 2048 个字符。' };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, message: '请输入有效的地址，例如 https://api.openai.com/v1。' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, message: 'Base URL 只支持 http 或 https 地址。' };
  }
  if (url.username || url.password) {
    return { ok: false, message: 'Base URL 不应包含用户名或密码。' };
  }
  if (url.search || url.hash) {
    return { ok: false, message: 'Base URL 不应包含查询参数（?）或 # 片段。' };
  }
  return { ok: true, value: url.toString().replace(/\/+$/, '') };
}

export function resolveBaseUrl(customBaseUrl: string, serverDefault: string): string {
  return customBaseUrl.trim() || serverDefault;
}
