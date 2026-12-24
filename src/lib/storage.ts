const SETTINGS_KEY = 'zhiban-ai:settings:v1';
const API_KEY_KEY = 'zhiban-ai:api-key';

export interface StoredPreferences {
  model: string;
  baseUrl: string;
  rememberKey: boolean;
  apiKey: string;
}

interface StoredSettings {
  model?: unknown;
  baseUrl?: unknown;
  rememberKey?: unknown;
}

export function loadPreferences(defaultModel: string): StoredPreferences {
  let stored: StoredSettings = {};
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) stored = JSON.parse(raw) as StoredSettings;
  } catch {
    stored = {};
  }
  const model = typeof stored.model === 'string' && stored.model.trim() ? stored.model.trim() : defaultModel;
  // 空字符串表示跟随服务端默认 Base URL；只有用户明确覆盖时才保存自定义地址。
  const baseUrl = typeof stored.baseUrl === 'string' ? stored.baseUrl.trim() : '';
  const rememberKey = typeof stored.rememberKey === 'boolean' ? stored.rememberKey : true;
  let apiKey = '';
  try {
    apiKey = (rememberKey ? localStorage : sessionStorage).getItem(API_KEY_KEY) || '';
  } catch {
    apiKey = '';
  }
  return { model, baseUrl, rememberKey, apiKey };
}

export function savePreferences(preferences: StoredPreferences): void {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        model: preferences.model,
        baseUrl: preferences.baseUrl,
        rememberKey: preferences.rememberKey,
      }),
    );
    localStorage.removeItem(API_KEY_KEY);
    sessionStorage.removeItem(API_KEY_KEY);
    if (preferences.apiKey) {
      (preferences.rememberKey ? localStorage : sessionStorage).setItem(API_KEY_KEY, preferences.apiKey);
    }
  } catch {
    // 浏览器可能禁用了本地存储；设置仍会在当前会话内存中生效。
  }
}
