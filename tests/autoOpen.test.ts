import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AUTO_OPEN_SETTING_KEY,
  readAutoOpenSetting,
  saveAutoOpenSetting,
  type AutoOpenSettingsLike,
} from '../src/lib/autoOpen.ts';

function fakeSettings(initial: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = { ...initial };
  const calls: string[] = [];
  const settings: AutoOpenSettingsLike = {
    get(name) {
      calls.push(`get:${name}`);
      return values[name];
    },
    set(name, value) {
      calls.push(`set:${name}`);
      values[name] = value;
    },
    saveAsync(callback) {
      calls.push('saveAsync');
      callback({ status: 'succeeded' });
    },
  };
  return { settings, values, calls };
}

describe('文档自动打开设置', () => {
  it('只有显式 true 才视为已开启', () => {
    const { settings } = fakeSettings({ [AUTO_OPEN_SETTING_KEY]: true });
    assert.equal(readAutoOpenSetting(settings), true);
    assert.equal(readAutoOpenSetting(fakeSettings({ [AUTO_OPEN_SETTING_KEY]: false }).settings), false);
    assert.equal(readAutoOpenSetting(fakeSettings({ [AUTO_OPEN_SETTING_KEY]: 'true' }).settings), false);
    assert.equal(readAutoOpenSetting(fakeSettings().settings), false);
  });

  it('读取设置抛错时安全返回 false', () => {
    const throwing: AutoOpenSettingsLike = {
      get() {
        throw new Error('document settings unavailable');
      },
      set() {},
      saveAsync() {},
    };
    assert.equal(readAutoOpenSetting(throwing), false);
  });

  it('写入 Office.AutoShowTaskpaneWithDocument 并 saveAsync', async () => {
    const { settings, values, calls } = fakeSettings();
    await saveAutoOpenSetting(settings, true);
    assert.equal(values[AUTO_OPEN_SETTING_KEY], true);
    assert.deepEqual(calls, [`set:${AUTO_OPEN_SETTING_KEY}`, 'saveAsync']);
    await saveAutoOpenSetting(settings, false);
    assert.equal(values[AUTO_OPEN_SETTING_KEY], false);
  });

  it('saveAsync 失败或同步抛错时 reject', async () => {
    const failing: AutoOpenSettingsLike = {
      get() {
        return undefined;
      },
      set() {},
      saveAsync(callback) {
        callback({ status: 'failed', error: { message: '权限不足' } });
      },
    };
    await assert.rejects(() => saveAutoOpenSetting(failing, true), /权限不足/);

    const throwing: AutoOpenSettingsLike = {
      get() {
        return undefined;
      },
      set() {},
      saveAsync() {
        throw new Error('当前为只读文档');
      },
    };
    await assert.rejects(() => saveAutoOpenSetting(throwing, true), /只读文档/);
  });

  it('兼容数值枚举 0 表示成功', async () => {
    let saved = false;
    const settings: AutoOpenSettingsLike = {
      get() {
        return undefined;
      },
      set() {},
      saveAsync(callback) {
        saved = true;
        callback({ status: 0 as unknown as string });
      },
    };
    await saveAutoOpenSetting(settings, true);
    assert.equal(saved, true);
  });
});
