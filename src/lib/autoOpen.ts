/**
 * 「打开文档时自动打开任务窗格」使用 Office 的文档级设置
 * `Office.AutoShowTaskpaneWithDocument`，配合 manifest 中
 * `<TaskpaneId>Office.AutoShowTaskpaneWithDocument</TaskpaneId>`。
 *
 * 该能力是文档范围的：需要在某个文档中开启并保存，之后重新打开该文档才会自动显示。
 */
export const AUTO_OPEN_SETTING_KEY = 'Office.AutoShowTaskpaneWithDocument';

export interface AutoOpenSettingsLike {
  get(name: string): unknown;
  set(name: string, value: unknown): void;
  saveAsync(callback: (result: { status?: string; error?: { message?: string } }) => void): void;
}

export function readAutoOpenSetting(settings: AutoOpenSettingsLike): boolean {
  try {
    return settings.get(AUTO_OPEN_SETTING_KEY) === true;
  } catch {
    return false;
  }
}

export function saveAutoOpenSetting(settings: AutoOpenSettingsLike, enabled: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    try {
      settings.set(AUTO_OPEN_SETTING_KEY, enabled);
      settings.saveAsync((result) => {
        if (settled) return;
        settled = true;
        const status = result?.status as unknown;
        const succeeded =
          (typeof status === 'string' && status.toLowerCase() === 'succeeded') || status === 0;
        if (succeeded) {
          resolve();
        } else {
          const detail = result?.error?.message ? `：${result.error.message}` : '';
          reject(new Error(`无法保存文档设置${detail}`));
        }
      });
    } catch (error) {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error('无法保存文档设置。'));
    }
  });
}
