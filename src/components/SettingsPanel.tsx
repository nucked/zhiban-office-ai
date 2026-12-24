import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ServerConfig } from '../types';
import type { StoredPreferences } from '../lib/storage';
import { checkBaseUrlInput, resolveBaseUrl } from '../lib/url';
import { fetchAvailableModels } from '../lib/api';
import { Icon } from './Icon';

interface SettingsPanelProps {
  open: boolean;
  config: ServerConfig;
  preferences: StoredPreferences;
  autoOpen: boolean;
  autoOpenSupported: boolean;
  onClose: () => void;
  onSave: (preferences: StoredPreferences, autoOpen: boolean) => void | Promise<void>;
}

export function SettingsPanel({
  open,
  config,
  preferences,
  autoOpen,
  autoOpenSupported,
  onClose,
  onSave,
}: SettingsPanelProps) {
  const [model, setModel] = useState(preferences.model);
  const [baseUrl, setBaseUrl] = useState(preferences.baseUrl);
  const [apiKey, setApiKey] = useState(preferences.apiKey);
  const [rememberKey, setRememberKey] = useState(preferences.rememberKey);
  const [autoOpenEnabled, setAutoOpenEnabled] = useState(autoOpen);
  const [showKey, setShowKey] = useState(false);
  const [formError, setFormError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const modelsAbortRef = useRef<AbortController | null>(null);

  function resetModels() {
    modelsAbortRef.current?.abort();
    modelsAbortRef.current = null;
    setModels([]);
    setModelsLoading(false);
    setModelsError('');
    setModelFilter('');
  }

  useEffect(() => {
    if (!open) return;
    setModel(preferences.model);
    setBaseUrl(preferences.baseUrl);
    setApiKey(preferences.apiKey);
    setRememberKey(preferences.rememberKey);
    setAutoOpenEnabled(autoOpen);
    setShowKey(false);
    setFormError('');
    setSaveError('');
    setSaving(false);
    resetModels();
  }, [open, preferences, autoOpen]);

  useEffect(() => {
    if (!open) {
      resetModels();
      return;
    }
    return () => {
      modelsAbortRef.current?.abort();
      modelsAbortRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleFetchModels() {
    if (modelsLoading || saving) return;
    const checkedBaseUrl = checkBaseUrlInput(baseUrl);
    if (!checkedBaseUrl.ok) {
      setFormError(checkedBaseUrl.message);
      return;
    }
    setFormError('');
    resetModels();
    const controller = new AbortController();
    modelsAbortRef.current = controller;
    setModelsLoading(true);
    try {
      const list = await fetchAvailableModels({
        baseUrl: checkedBaseUrl.value,
        apiKey: apiKey.trim(),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setModels(list);
      if (list.length === 0) {
        setModelsError('服务返回了空的模型列表，请确认该服务是否支持 OpenAI 兼容的 /models 接口。');
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setModelsError(
        error instanceof Error && error.message ? error.message : '获取可用模型失败，请重试。',
      );
    } finally {
      if (modelsAbortRef.current === controller) {
        modelsAbortRef.current = null;
        setModelsLoading(false);
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const checkedBaseUrl = checkBaseUrlInput(baseUrl);
    if (!checkedBaseUrl.ok) {
      setFormError(checkedBaseUrl.message);
      return;
    }
    setFormError('');
    setSaveError('');
    setSaving(true);
    try {
      await onSave(
        {
          model: model.trim() || config.defaultModel,
          baseUrl: checkedBaseUrl.value,
          rememberKey,
          apiKey: apiKey.trim(),
        },
        autoOpenSupported ? autoOpenEnabled : autoOpen,
      );
    } catch (error) {
      setSaveError(
        error instanceof Error && error.message ? error.message : '保存设置失败，请重试。',
      );
    } finally {
      setSaving(false);
    }
  }

  const effectiveBaseUrl = resolveBaseUrl(baseUrl, config.baseUrl);
  const baseUrlMaxLength = config.limits.baseUrlChars ?? 2048;
  const normalizedModel = model.trim();
  const filteredModels = models.filter((item) =>
    item.toLowerCase().includes(modelFilter.trim().toLowerCase()),
  );

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="settings-head">
          <div>
            <p className="eyebrow">连接设置</p>
            <h2 id="settings-title">模型与密钥</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭设置" title="关闭设置">
            <Icon name="close" size={19} />
          </button>
        </div>

        <form className="settings-form" onSubmit={handleSubmit}>
          {config.mock ? (
            <div className="notice notice-warn">
              <Icon name="info" size={16} />
              <p>
                当前服务端开启了演示模式，会返回本地示例，不会调用真实模型；在这里修改 Base URL 或填写密钥暂时不会生效。请在服务端 <code>.env</code> 中把 <code>MOCK_LLM</code> 设为 <code>0</code> 并重启服务。
              </p>
            </div>
          ) : null}

          <label className={`checkbox-row auto-open-row${autoOpenSupported ? '' : ' is-disabled'}`}>
            <input
              type="checkbox"
              checked={autoOpenSupported ? autoOpenEnabled : false}
              disabled={!autoOpenSupported || saving}
              onChange={(event) => setAutoOpenEnabled(event.target.checked)}
              data-testid="settings-auto-open"
            />
            <span>
              <strong>打开文档时自动打开智办 AI</strong>
              <small>
                {autoOpenSupported
                  ? '仅对当前文档生效。开启后请保存文档，之后重新打开该文档时会自动显示任务窗格。'
                  : '当前是浏览器预览，在 Office 文档中打开任务窗格后即可开启。'}
              </small>
            </span>
          </label>

          <div className="field">
            <div className="field-label-row">
              <label className="field-label" htmlFor="settings-base-url">
                Base URL
              </label>
              <button
                type="button"
                className="text-button subtle"
                onClick={() => {
                  setBaseUrl('');
                  setFormError('');
                  resetModels();
                }}
              >
                使用服务端默认
              </button>
            </div>
            <input
              id="settings-base-url"
              className="text-input"
              value={baseUrl}
              onChange={(event) => {
                setBaseUrl(event.target.value);
                if (formError) setFormError('');
                resetModels();
              }}
              placeholder={config.baseUrl}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={baseUrlMaxLength}
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? 'settings-base-url-error' : 'settings-base-url-hint'}
              data-testid="settings-base-url"
            />
            {formError ? (
              <p id="settings-base-url-error" className="field-error" role="alert">
                {formError}
              </p>
            ) : (
              <p id="settings-base-url-hint" className="field-hint">
                OpenAI 兼容服务地址，例如 <code>https://api.openai.com/v1</code>。留空则使用服务端默认地址；无需在末尾写 <code>/chat/completions</code>，写了也可以。
              </p>
            )}
          </div>

          <div className="field">
            <div className="field-label-row">
              <label className="field-label" htmlFor="settings-model">
                模型名称
              </label>
              <button
                type="button"
                className="text-button subtle"
                onClick={() => setModel(config.defaultModel)}
              >
                使用默认
              </button>
            </div>
            <input
              id="settings-model"
              className="text-input"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={config.defaultModel}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={120}
            />
            <p className="field-hint">
              服务端默认模型为 <code>{config.defaultModel}</code>，填写其他模型名称可覆盖它。
            </p>
            <div className="model-toolbar">
              <button
                type="button"
                className="button ghost button-compact"
                onClick={() => void handleFetchModels()}
                disabled={modelsLoading || saving}
                data-testid="fetch-models"
              >
                {modelsLoading ? (
                  <span className="mini-spinner" aria-hidden="true" />
                ) : (
                  <Icon name="refresh" size={14} />
                )}
                {modelsLoading ? '正在获取模型…' : '获取可用模型'}
              </button>
              {models.length > 0 ? (
                <span className="model-count">找到 {models.length} 个模型</span>
              ) : null}
            </div>
            {modelsError ? (
              <p className="field-error" role="alert" data-testid="models-error">
                {modelsError}
              </p>
            ) : null}
            {models.length > 0 ? (
              <div className="model-picker" data-testid="model-picker">
                <div className="model-picker-head">
                  <span>点击选择模型</span>
                  <button type="button" className="text-button subtle" onClick={resetModels}>
                    收起
                  </button>
                </div>
                {models.length > 8 ? (
                  <input
                    className="text-input model-filter"
                    value={modelFilter}
                    onChange={(event) => setModelFilter(event.target.value)}
                    placeholder="筛选模型…"
                    aria-label="筛选可用模型"
                    autoComplete="off"
                    spellCheck={false}
                  />
                ) : null}
                <div className="model-list" role="listbox" aria-label="可用模型">
                  {filteredModels.map((item) => {
                    const selected = item === normalizedModel;
                    return (
                      <button
                        key={item}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`model-option${selected ? ' is-selected' : ''}`}
                        onClick={() => setModel(item)}
                        title={item}
                        data-testid="model-option"
                      >
                        <span className="model-option-name">{item}</span>
                        {selected ? <Icon name="check" size={14} /> : null}
                      </button>
                    );
                  })}
                  {filteredModels.length === 0 ? (
                    <p className="model-empty">没有匹配的模型</p>
                  ) : null}
                </div>
                {normalizedModel && !models.includes(normalizedModel) ? (
                  <p className="field-hint model-note">
                    当前填写的模型不在返回列表中，你仍然可以手动使用它。
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="settings-key">
              API Key（可选）
            </label>
            <div className="key-input-row">
              <input
                id="settings-key"
                className="text-input"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(event) => {
                  setApiKey(event.target.value);
                  resetModels();
                }}
                placeholder={config.serverKeyConfigured ? '服务端已配置，可留空' : 'sk-…'}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={512}
              />
              <button
                type="button"
                className="visibility-toggle"
                onClick={() => setShowKey((value) => !value)}
                aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
              >
                {showKey ? '隐藏' : '显示'}
              </button>
            </div>
            <p className="field-hint">
              {config.serverKeyConfigured
                ? '服务端已配置全局密钥，这里留空会使用它；填写后优先使用你的密钥。'
                : '还没有服务端密钥时，请在模型服务商处获取 API Key 并填在这里。'}
            </p>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={rememberKey}
              onChange={(event) => setRememberKey(event.target.checked)}
            />
            <span>
              <strong>在此设备记住密钥</strong>
              <small>{rememberKey ? '关闭浏览器后仍保留在本机浏览器中。' : '仅保留到本次会话结束。'}</small>
            </span>
          </label>

          <div className="settings-info">
            <div className="settings-info-row">
              <span>服务端默认地址</span>
              <code title={config.baseUrl}>{config.baseUrl}</code>
            </div>
            <div className="settings-info-row">
              <span>当前使用地址</span>
              <code title={effectiveBaseUrl}>{effectiveBaseUrl}</code>
            </div>
            <div className="settings-info-row">
              <span>请求方式</span>
              <span>OpenAI 兼容 · 流式输出</span>
            </div>
            <div className="settings-info-row">
              <span>密钥处理</span>
              <span>{config.serverKeyConfigured ? '浏览器 Key 优先于服务端 Key' : '仅浏览器持有，经本地服务转发'}</span>
            </div>
          </div>

          <div className="settings-note">
            <Icon name="key" size={16} />
            <p>
              API Key 不会写入智办 AI 的服务端存储；它只保存在当前浏览器或会话内，并随请求发送到你填写的 Base URL。自定义 Base URL 会保存在此浏览器中。请只使用你信任的模型服务，并仅在可信设备上选择“记住密钥”。
            </p>
          </div>

          <div className="settings-actions">
            <button type="button" className="button ghost" onClick={onClose} disabled={saving}>
              取消
            </button>
            <button type="submit" className="button primary" data-testid="save-settings" disabled={saving}>
              {saving ? <span className="mini-spinner light" aria-hidden="true" /> : <Icon name="check" size={16} />}
              {saving ? '保存中…' : '保存设置'}
            </button>
          </div>
          {saveError ? (
            <p className="field-error save-error" role="alert">
              {saveError}
            </p>
          ) : null}
        </form>
      </aside>
    </div>
  );
}
