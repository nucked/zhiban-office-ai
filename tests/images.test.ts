import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  MAX_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_TOTAL_IMAGE_BYTES,
  validateImageCandidate,
} from '../src/lib/images.ts';

describe('前端图片附件校验', () => {
  it('接受 PNG、JPEG、WebP 并拒绝其他图片或不支持的类型', () => {
    assert.equal(validateImageCandidate({ name: 'a.png', type: 'image/png', size: 1024 }, []), null);
    assert.equal(validateImageCandidate({ name: 'a.jpg', type: 'image/jpeg', size: 1024 }, []), null);
    assert.equal(validateImageCandidate({ name: 'a.webp', type: 'image/webp', size: 1024 }, []), null);
    assert.match(
      validateImageCandidate({ name: 'a.svg', type: 'image/svg+xml', size: 1024 }, []) ?? '',
      /仅支持 PNG、JPEG、WebP/,
    );
    assert.match(
      validateImageCandidate({ name: 'a.gif', type: 'image/gif', size: 1024 }, []) ?? '',
      /仅支持 PNG、JPEG、WebP/,
    );
    assert.match(
      validateImageCandidate({ name: 'empty.png', type: 'image/png', size: 0 }, []) ?? '',
      /不能为空|内容为空/,
    );
  });

  it('限制单张大小、总大小与数量', () => {
    assert.match(
      validateImageCandidate({ name: 'big.png', type: 'image/png', size: MAX_IMAGE_BYTES + 1 }, []) ?? '',
      /超过 3 MB/,
    );
    const existing = Array.from({ length: MAX_IMAGES }, () => ({ size: 100 }));
    assert.match(
      validateImageCandidate({ name: 'extra.png', type: 'image/png', size: 100 }, existing) ?? '',
      new RegExp(`最多添加 ${MAX_IMAGES} 张`),
    );
    const almostFull = [{ size: MAX_TOTAL_IMAGE_BYTES - 1024 }];
    assert.match(
      validateImageCandidate({ name: 'more.png', type: 'image/png', size: 2048 }, almostFull) ?? '',
      /总大小不能超过 8 MB/,
    );
    assert.equal(
      validateImageCandidate({ name: 'fit.png', type: 'image/png', size: 1024 }, almostFull),
      null,
    );
  });
});
