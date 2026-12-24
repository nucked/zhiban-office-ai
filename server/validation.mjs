import { LIMITS, normalizeBaseUrl } from './config.mjs';

export const HOSTS = new Set(['word', 'excel', 'powerpoint']);
const CONTEXT_KINDS = new Set(['selection', 'document', 'sheet', 'slide', 'none']);

export class RequestError extends Error {
  constructor(code, message, status = 400, extra = undefined) {
    super(message);
    this.name = 'RequestError';
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function countChars(value) {
  return [...value].length;
}

const IMAGE_DATA_URL_PATTERN = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

function matchesImageSignature(mimeType, bytes) {
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/** 校验 /api/chat 附带的图片：仅接受 PNG / JPEG / WebP 的 base64 data URL。 */
export function validateImages(images) {
  if (images === undefined || images === null) return [];
  if (!Array.isArray(images)) {
    throw new RequestError('INVALID_IMAGES', 'images 必须是图片 data URL 数组');
  }
  if (images.length > LIMITS.maxImages) {
    throw new RequestError('TOO_MANY_IMAGES', `一次最多发送 ${LIMITS.maxImages} 张图片`);
  }
  let totalBytes = 0;
  return images.map((value, index) => {
    const label = `第 ${index + 1} 张图片`;
    if (typeof value !== 'string') {
      throw new RequestError('INVALID_IMAGE', `${label}格式无效`);
    }
    const trimmed = value.trim();
    const match = IMAGE_DATA_URL_PATTERN.exec(trimmed);
    if (!match) {
      throw new RequestError(
        'INVALID_IMAGE',
        `${label}格式无效：仅支持 PNG、JPEG、WebP 的 base64 图片`,
      );
    }
    const mimeType = match[1];
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length === 0) {
      throw new RequestError('INVALID_IMAGE', `${label}内容为空`);
    }
    if (bytes.length > LIMITS.maxImageBytes) {
      throw new RequestError(
        'IMAGE_TOO_LARGE',
        `${label}超过 ${Math.round(LIMITS.maxImageBytes / (1024 * 1024))} MB 限制`,
      );
    }
    if (!matchesImageSignature(mimeType, bytes)) {
      throw new RequestError('INVALID_IMAGE', `${label}内容与声明的图片格式不符`);
    }
    totalBytes += bytes.length;
    if (totalBytes > LIMITS.maxImagesTotalBytes) {
      throw new RequestError(
        'IMAGES_TOO_LARGE',
        `图片总大小超过 ${Math.round(LIMITS.maxImagesTotalBytes / (1024 * 1024))} MB 限制`,
      );
    }
    return trimmed;
  });
}

/**
 * 校验并裁剪 /api/chat 请求体。抛出的错误都带有稳定错误码，方便前端展示。
 */
export function validateChatRequest(input) {
  if (!isPlainObject(input)) {
    throw new RequestError('INVALID_REQUEST', '请求体必须是 JSON 对象');
  }

  const { host, messages, context, model, baseUrl, images } = input;
  if (!HOSTS.has(host)) {
    throw new RequestError('INVALID_HOST', '不支持的 Office 宿主类型');
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    throw new RequestError('INVALID_MESSAGES', 'messages 必须是非空数组');
  }
  if (messages.length > LIMITS.maxMessages) {
    throw new RequestError('TOO_MANY_MESSAGES', `一次最多发送 ${LIMITS.maxMessages} 条消息`);
  }

  let totalChars = 0;
  const normalizedMessages = messages.map((message, index) => {
    if (!isPlainObject(message)) {
      throw new RequestError('INVALID_MESSAGES', `第 ${index + 1} 条消息格式无效`);
    }
    if (message.role !== 'user' && message.role !== 'assistant') {
      throw new RequestError('INVALID_ROLE', 'messages 仅支持 user 与 assistant 角色');
    }
    if (typeof message.content !== 'string' || !message.content.trim()) {
      throw new RequestError('INVALID_MESSAGES', `第 ${index + 1} 条消息内容不能为空`);
    }
    if (countChars(message.content) > LIMITS.messageChars) {
      throw new RequestError(
        'MESSAGE_TOO_LONG',
        `单条消息不能超过 ${LIMITS.messageChars.toLocaleString()} 个字符`,
      );
    }
    totalChars += countChars(message.content);
    return { role: message.role, content: message.content.trim() };
  });

  if (totalChars > LIMITS.totalMessageChars) {
    throw new RequestError(
      'CONVERSATION_TOO_LONG',
      `对话内容过长，请新建对话后重试（最多 ${LIMITS.totalMessageChars.toLocaleString()} 字符）`,
    );
  }
  if (normalizedMessages.at(-1).role !== 'user') {
    throw new RequestError('INVALID_MESSAGES', '最后一条消息必须来自用户');
  }

  let normalizedContext = null;
  if (context !== undefined && context !== null) {
    if (!isPlainObject(context)) {
      throw new RequestError('INVALID_CONTEXT', 'context 格式无效');
    }
    if (typeof context.text !== 'string') {
      throw new RequestError('INVALID_CONTEXT', 'context.text 必须是字符串');
    }
    if (countChars(context.text) > LIMITS.contextChars) {
      throw new RequestError(
        'CONTEXT_TOO_LONG',
        `文档上下文不能超过 ${LIMITS.contextChars.toLocaleString()} 个字符`,
      );
    }
    const text = context.text.trim();
    if (text) {
      normalizedContext = {
        kind: CONTEXT_KINDS.has(context.kind) ? context.kind : 'selection',
        title: typeof context.title === 'string' ? context.title.slice(0, 120) : '',
        text,
      };
    }
  }

  let normalizedModel;
  if (model !== undefined && model !== null && model !== '') {
    if (typeof model !== 'string') {
      throw new RequestError('INVALID_MODEL', 'model 必须是字符串');
    }
    normalizedModel = model.trim();
    if (
      !normalizedModel ||
      normalizedModel.length > LIMITS.maxModelNameChars ||
      !/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/.test(normalizedModel)
    ) {
      throw new RequestError('INVALID_MODEL', '模型名称格式无效');
    }
  }

  const normalizedBaseUrl = validateBaseUrl(baseUrl);
  const normalizedImages = validateImages(images);

  return {
    host,
    messages: normalizedMessages,
    context: normalizedContext,
    model: normalizedModel,
    baseUrl: normalizedBaseUrl,
    images: normalizedImages,
  };
}

/** 校验浏览器覆盖的 Base URL；空值表示使用服务端默认地址。 */
export function validateBaseUrl(baseUrl) {
  if (baseUrl === undefined || baseUrl === null || baseUrl === '') return undefined;
  if (typeof baseUrl !== 'string') {
    throw new RequestError('INVALID_BASE_URL', 'Base URL 必须是字符串');
  }
  try {
    return normalizeBaseUrl(baseUrl, 'Base URL');
  } catch (error) {
    throw new RequestError(
      'INVALID_BASE_URL',
      error instanceof Error ? error.message : 'Base URL 格式无效',
    );
  }
}

/** 校验 POST /api/models 的请求体。 */
export function validateModelsRequest(input) {
  if (input === undefined || input === null) return { baseUrl: undefined };
  if (!isPlainObject(input)) {
    throw new RequestError('INVALID_REQUEST', '请求体必须是 JSON 对象');
  }
  return { baseUrl: validateBaseUrl(input.baseUrl) };
}

/** 从请求头读取 BYOK 密钥；只做格式检查，不做任何日志记录。 */
export function validateApiKey(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > LIMITS.maxApiKeyChars || /[\r\n\0]/.test(value)) {
    throw new RequestError('INVALID_API_KEY', 'API Key 格式无效');
  }
  return value.trim();
}
