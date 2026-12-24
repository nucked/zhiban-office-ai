import type { ChatImage } from '../types';

export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 8 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export interface ImageCandidate {
  name: string;
  type: string;
  size: number;
}

/** 校验待添加的图片；返回 null 表示可以添加，否则返回面向用户的中文原因。 */
export function validateImageCandidate(
  candidate: ImageCandidate,
  existing: ReadonlyArray<{ size: number }>,
): string | null {
  const name = candidate.name || '截图';
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(candidate.type)) {
    return `仅支持 PNG、JPEG、WebP 图片：${name}`;
  }
  if (!Number.isFinite(candidate.size) || candidate.size <= 0) {
    return `图片内容为空：${name}`;
  }
  if (candidate.size > MAX_IMAGE_BYTES) {
    return `图片「${name}」超过 ${MAX_IMAGE_BYTES / (1024 * 1024)} MB 限制`;
  }
  if (existing.length >= MAX_IMAGES) {
    return `最多添加 ${MAX_IMAGES} 张图片`;
  }
  const total =
    existing.reduce((sum, item) => sum + Math.max(0, item.size), 0) + candidate.size;
  if (total > MAX_TOTAL_IMAGE_BYTES) {
    return `图片总大小不能超过 ${MAX_TOTAL_IMAGE_BYTES / (1024 * 1024)} MB`;
  }
  return null;
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        resolve(reader.result);
      } else {
        reject(new Error('图片读取结果无效'));
      }
    };
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

/** 把浏览器选择的文件或剪贴板截图转成可发送的图片列表，越限的文件会被跳过并给出提示。 */
export async function prepareImages(
  files: File[],
  existing: ChatImage[],
): Promise<{ images: ChatImage[]; errors: string[] }> {
  const images = [...existing];
  const errors: string[] = [];
  let added = 0;
  for (const file of files) {
    const name = file.name || `截图 ${images.length + 1}`;
    const error = validateImageCandidate({ name, type: file.type, size: file.size }, images);
    if (error) {
      errors.push(error);
      continue;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      const mimeType = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(dataUrl)?.[1] ?? file.type;
      added += 1;
      images.push({
        id: `image-${Date.now()}-${added}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        mimeType,
        size: file.size,
        dataUrl,
      });
    } catch {
      errors.push(`读取图片失败：${name}`);
    }
  }
  return { images, errors };
}
