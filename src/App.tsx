import { useCallback, useEffect, useRef, useState } from 'react';

import { ChatMessages } from './components/ChatMessages';
import { Composer } from './components/Composer';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ContextCard } from './components/ContextCard';
import { BrandMark, Icon } from './components/Icon';
import { QuickActions } from './components/QuickActions';
import { SettingsPanel } from './components/SettingsPanel';
import { HOST_LABEL, QUICK_ACTIONS } from './lib/actions';
import { ApiError, fetchServerConfig, streamChat } from './lib/api';
import { prepareImages } from './lib/images';
import { parseMatrixFromMarkdown } from './lib/markdown';
import { isProofreadingRequest } from './lib/locate';
import { createHostRuntime, toUserFacingOfficeError, type HostRuntime } from './lib/office';
import { loadPreferences, savePreferences, type StoredPreferences } from './lib/storage';
import type {
  ChatImage,
  ChatMessage,
  DocContext,
  Host,
  OfficeAction,
  ServerConfig,
  ToastState,
} from './types';

type BootStatus = 'loading' | 'ready' | 'error';

const HERO_COPY: Record<Host, { before: string; accent: string; description: string }> = {
  word: {
    before: '把想法，写进',
    accent: '你的文档。',
    description: '总结、润色、扩写或翻译当前选区。智办 AI 读懂你正在写的内容，把结果送回文档。',
  },
  excel: {
    before: '让数据，',
    accent: '开口说话。',
    description: '分析趋势、编写公式、整理脏数据。直接基于当前表格提问，再把结果写回工作表。',
  },
  powerpoint: {
    before: '把灵感，变成',
    accent: '一页好故事。',
    description: '从大纲、精简文案到演讲备注。让 AI 读懂当前幻灯片，并一键排成新的页面。',
  },
};

const COMPOSER_PLACEHOLDER: Record<Host, string> = {
  word: '告诉 AI 想怎么改，直接提问，或粘贴截图…',
  excel: '问数据、写公式，或粘贴表格截图分析…',
  powerpoint: '生成大纲、精简文字，或粘贴幻灯片截图…',
};

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError')
  );
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 某些 Office WebView 会禁用 Clipboard API，退回 execCommand。
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
}

function BootScreen({
  status,
  error,
  onRetry,
}: {
  status: Exclude<BootStatus, 'ready'>;
  error: string;
  onRetry: () => void;
}) {
  return (
    <div className="boot-screen">
      <BrandMark size={54} />
      {status === 'loading' ? (
        <>
          <div className="boot-spinner" aria-hidden="true" />
          <h1>正在连接你的 Office</h1>
          <p>读取当前内容，准备模型工作台…</p>
        </>
      ) : (
        <>
          <div className="boot-error-icon">
            <Icon name="alert" size={22} />
          </div>
          <h1>暂时连不上智办 AI</h1>
          <p>{error || '初始化失败，请稍后重试。'}</p>
          <button type="button" className="button primary" onClick={onRetry}>
            <Icon name="refresh" size={16} />
            重新连接
          </button>
          <p className="boot-hint">
            请确认本地服务已启动：开发时运行 <code>pnpm dev</code>，或构建后运行 <code>pnpm start</code>。
          </p>
        </>
      )}
    </div>
  );
}

export default function App() {
  const [bootStatus, setBootStatus] = useState<BootStatus>('loading');
  const [bootError, setBootError] = useState('');
  const [bootAttempt, setBootAttempt] = useState(0);
  const [runtime, setRuntime] = useState<HostRuntime | null>(null);
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [preferences, setPreferences] = useState<StoredPreferences>({
    model: 'deepseek-chat',
    baseUrl: '',
    rememberKey: true,
    apiKey: '',
  });
  const [autoOpen, setAutoOpen] = useState(false);

  const [context, setContext] = useState<DocContext | null>(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [contextEnabled, setContextEnabled] = useState(true);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pendingImages, setPendingImages] = useState<ChatImage[]>([]);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [locating, setLocating] = useState<{ messageId: string; target: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<{ message: ChatMessage; action: OfficeAction } | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastCounter = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  const previousMessageCountRef = useRef(0);
  const stickToBottomRef = useRef(true);

  const isStreaming = streamingId !== null;

  const showToast = useCallback((message: string, tone: ToastState['tone'] = 'success') => {
    toastCounter.current += 1;
    setToast({ id: toastCounter.current, message, tone });
  }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const cancelPendingAction = useCallback(() => setPendingAction(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 启动：判断是否运行在 Office 宿主中、读取服务端公开配置和本地偏好。
  useEffect(() => {
    let cancelled = false;
    setBootStatus('loading');
    setBootError('');

    (async () => {
      try {
        const [nextRuntime, nextConfig] = await Promise.all([createHostRuntime(), fetchServerConfig()]);
        if (cancelled) return;
        nextRuntime.setContextLimit(nextConfig.limits.contextChars);
        const nextPreferences = loadPreferences(nextConfig.defaultModel);
        const nextAutoOpen = await nextRuntime.getAutoOpen().catch(() => false);
        if (cancelled) return;
        setRuntime(nextRuntime);
        setConfig(nextConfig);
        setPreferences(nextPreferences);
        setAutoOpen(nextAutoOpen);
        setBootStatus('ready');
      } catch (error) {
        if (cancelled) return;
        setBootError(error instanceof Error ? error.message : '初始化失败，请稍后重试。');
        setBootStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [bootAttempt]);

  const loadContext = useCallback(
    async (showSpinner = true) => {
      if (!runtime) return;
      if (showSpinner) setContextLoading(true);
      try {
        const next = await runtime.getContext();
        setContext(next);
      } catch (error) {
        showToast(toUserFacingOfficeError(error), 'error');
      } finally {
        if (showSpinner) setContextLoading(false);
      }
    },
    [runtime, showToast],
  );

  useEffect(() => {
    if (runtime) void loadContext();
  }, [runtime, loadContext]);

  // 新消息到达或流式输出时自动贴底；用户主动向上滚动则暂停自动跟随。
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (messages.length > previousMessageCountRef.current) {
      stickToBottomRef.current = true;
    }
    previousMessageCountRef.current = messages.length;
    if (stickToBottomRef.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages]);

  const contextIncluded = Boolean(contextEnabled && context?.text.trim());

  const runTurn = async (
    history: ChatMessage[],
    rawUserText: string,
    attachedImages: ChatImage[] = [],
  ) => {
    if (!runtime || !config) return;
    const userText = rawUserText.trim();
    if (!userText || abortRef.current) return;

    const userMessage: ChatMessage = {
      id: createId('user'),
      role: 'user',
      content: userText,
      status: 'done',
      images: attachedImages.length > 0 ? attachedImages : undefined,
      createdAt: Date.now(),
    };
    const assistantId = createId('assistant');
    const contextForTurn = contextIncluded && context ? context : null;
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      contextText: contextForTurn?.text,
      isProofreading: isProofreadingRequest(userText),
      createdAt: Date.now(),
    };

    const apiHistory = history
      .filter(
        (message) =>
          message.content.trim() &&
          (message.status === 'done' || message.status === 'stopped') &&
          (message.role === 'user' || message.role === 'assistant'),
      )
      .slice(-18)
      .map((message) => ({ role: message.role, content: message.content }));

    const apiMessages = [...apiHistory, { role: 'user' as const, content: userText }];
    const controller = new AbortController();
    abortRef.current = controller;
    setMessages([...history, userMessage, assistantMessage]);
    setStreamingId(assistantId);

    try {
      await streamChat({
        host: runtime.host,
        messages: apiMessages,
        context: contextForTurn,
        model: preferences.model,
        baseUrl: preferences.baseUrl,
        apiKey: preferences.apiKey,
        signal: controller.signal,
        images: attachedImages.map((image) => image.dataUrl),
        onDelta: (delta) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId ? { ...message, content: message.content + delta } : message,
            ),
          );
        },
      });
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantId ? { ...message, status: 'done' } : message,
        ),
      );
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId ? { ...message, status: 'stopped' } : message,
          ),
        );
      } else {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  status: 'error',
                  error: error instanceof Error ? error.message : '生成回答时发生错误，请重试。',
                  errorCode: error instanceof ApiError ? error.code : undefined,
                }
              : message,
          ),
        );
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setStreamingId((current) => (current === assistantId ? null : current));
    }
  };

  const handleSend = (textOverride?: string) => {
    const isNormalSend = textOverride === undefined;
    const images = isNormalSend ? pendingImages : [];
    const typed = (textOverride ?? draft).trim();
    const text = typed || (images.length > 0 ? '请分析这张图片（截图）的内容。' : '');
    if (!text || isStreaming || !runtime) return;
    if (isNormalSend) {
      setDraft('');
      setPendingImages([]);
    }
    void runTurn(messages, text, images);
  };

  const handleAttachImages = async (files: File[]) => {
    if (files.length === 0 || isStreaming) return;
    const result = await prepareImages(files, pendingImages);
    setPendingImages(result.images);
    if (result.errors.length > 0) showToast(result.errors[0], 'error');
  };

  const handleRemoveImage = (imageId: string) => {
    setPendingImages((current) => current.filter((image) => image.id !== imageId));
  };

  const handleQuickAction = (prompt: string) => {
    if (isStreaming || !context?.text.trim()) return;
    void runTurn(messages, prompt);
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleRetry = (assistantId: string) => {
    if (abortRef.current) return;
    const assistantIndex = messages.findIndex((message) => message.id === assistantId);
    if (assistantIndex < 0) return;
    let userIndex = assistantIndex - 1;
    while (userIndex >= 0 && messages[userIndex].role !== 'user') userIndex -= 1;
    if (userIndex < 0) return;
    const userText = messages[userIndex].content;
    const userImages = messages[userIndex].images ?? [];
    const before = messages.slice(0, userIndex);
    void runTurn(before, userText, userImages);
  };

  const executeApply = async (message: ChatMessage, action: OfficeAction) => {
    if (!runtime || applyingKey) return;
    const key = `${message.id}:${action}`;
    setApplyingKey(key);
    try {
      const result = await runtime.apply(message.content, action);
      showToast(result.message, runtime.isDemo ? 'info' : 'success');
      void loadContext(false);
    } catch (error) {
      showToast(toUserFacingOfficeError(error), 'error');
    } finally {
      setApplyingKey(null);
      setPendingAction(null);
    }
  };

  const handleApply = (message: ChatMessage, action: OfficeAction) => {
    if (!runtime || applyingKey || isStreaming) return;
    if (action === 'excel-write-selection') {
      try {
        const parsed = parseMatrixFromMarkdown(message.content);
        if (parsed.matrix.length === 0) throw new Error('回答中没有可写入表格的数据。');
      } catch (error) {
        showToast(error instanceof Error ? error.message : '回答中没有可写入表格的数据。', 'error');
        return;
      }
      setPendingAction({ message, action });
      return;
    }
    void executeApply(message, action);
  };

  const handleLocate = async (message: ChatMessage, candidates: string[], primaryTarget: string) => {
    if (!runtime || locating) return;
    setLocating({ messageId: message.id, target: primaryTarget });
    try {
      const result = await runtime.locate(candidates);
      showToast(result.message, result.found ? 'success' : 'error');
    } catch (error) {
      showToast(toUserFacingOfficeError(error), 'error');
    } finally {
      setLocating(null);
    }
  };

  const handleConfirmWrite = () => {
    if (!pendingAction) return;
    void executeApply(pendingAction.message, pendingAction.action);
  };

  const handleNewChat = () => {
    if (isStreaming) return;
    setMessages([]);
    setDraft('');
    setPendingImages([]);
    setPendingAction(null);
    previousMessageCountRef.current = 0;
    stickToBottomRef.current = true;
    inputRef.current?.focus();
    void loadContext(false);
  };

  const handleCopy = async (text: string) => {
    const ok = await copyToClipboard(text);
    showToast(ok ? '已复制到剪贴板' : '复制失败，请手动选择文本复制', ok ? 'success' : 'error');
  };

  const handleSaveSettings = async (next: StoredPreferences, nextAutoOpen: boolean) => {
    const normalized: StoredPreferences = {
      ...next,
      model: next.model.trim() || config?.defaultModel || 'deepseek-chat',
      baseUrl: next.baseUrl.trim(),
      apiKey: next.apiKey.trim(),
    };
    const autoOpenChanged = !runtime?.isDemo && nextAutoOpen !== autoOpen;
    if (autoOpenChanged && runtime) {
      await runtime.setAutoOpen(nextAutoOpen);
      setAutoOpen(nextAutoOpen);
    }
    savePreferences(normalized);
    setPreferences(normalized);
    setSettingsOpen(false);
    showToast(
      autoOpenChanged
        ? nextAutoOpen
          ? '已开启自动打开：请保存当前文档，之后重新打开会自动显示智办 AI'
          : '已关闭自动打开'
        : '设置已保存',
      'success',
    );
    window.setTimeout(() => inputRef.current?.focus(), 50);
  };

  if (bootStatus !== 'ready' || !runtime || !config) {
    return (
      <BootScreen
        status={bootStatus === 'ready' ? 'loading' : bootStatus}
        error={bootError}
        onRetry={() => setBootAttempt((value) => value + 1)}
      />
    );
  }

  const hostLabel = HOST_LABEL[runtime.host];
  const hero = HERO_COPY[runtime.host];
  const quickActionsEnabled = !isStreaming && !applyingKey && Boolean(context?.text.trim());
  const demoBanner = config.mock
    ? runtime.isDemo
      ? '演示模式 · 回答由本地示例生成，浏览器预览不会修改文件。'
      : '演示模式 · 回答由本地示例生成，未调用真实模型。'
    : runtime.isDemo
      ? '浏览器预览 · 不会修改 Office 文件，模型调用使用服务端配置。'
      : null;
  const privacyText = config.mock
    ? '演示模式不会把文档内容发送到任何外部模型服务。'
    : '密钥保存在本机；文档内容只会发送到你配置的模型服务。';

  return (
    <div className="app" data-host={runtime.host}>
      <header className="app-header">
        <div className="brand">
          <BrandMark size={35} />
          <div className="brand-copy">
            <span className="brand-name">智办 AI</span>
            <span className="brand-tag" data-host={runtime.host}>
              <span className="brand-tag-dot" aria-hidden="true" />
              {hostLabel}
            </span>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="header-new-chat"
            onClick={handleNewChat}
            disabled={isStreaming || messages.length === 0}
            title={messages.length === 0 ? '还没有对话' : '开始新对话'}
          >
            <Icon name="plus" size={15} />
            <span className="new-chat-label">新对话</span>
          </button>
          <button
            type="button"
            className="icon-button header-settings"
            onClick={() => setSettingsOpen(true)}
            aria-label="打开模型设置"
            title="模型与密钥"
            data-testid="open-settings"
          >
            <Icon name="settings" size={19} />
          </button>
        </div>
      </header>

      {demoBanner ? (
        <div className="demo-banner" role="status">
          <Icon name="info" size={14} />
          <span>{demoBanner}</span>
        </div>
      ) : null}

      <ContextCard
        context={context}
        loading={contextLoading}
        enabled={contextEnabled}
        onEnabledChange={setContextEnabled}
        onRefresh={() => void loadContext()}
        disabled={isStreaming || Boolean(applyingKey)}
      />

      <main
        className="scroll-area"
        ref={scrollRef}
        onScroll={() => {
          const element = scrollRef.current;
          if (!element) return;
          stickToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 96;
        }}
      >
        {messages.length === 0 ? (
          <section className="welcome">
            <div className="hero">
              <div className="hero-kicker">
                <span className="hero-kicker-icon">
                  <Icon name="spark" size={12} />
                </span>
                {runtime.isDemo ? `浏览器演示 · 模拟 ${hostLabel}` : `已连接 ${hostLabel}`}
              </div>
              <h1>
                {hero.before}
                <br />
                <span className="hero-accent">{hero.accent}</span>
              </h1>
              <p className="hero-description">{hero.description}</p>
            </div>

            <section className="quick-section" aria-label="快捷操作">
              <div className="section-heading">
                <span>快捷开始</span>
                <span className="section-note">{context?.text.trim() ? '基于当前内容' : '先读取到当前内容'}</span>
              </div>
              <QuickActions
                actions={QUICK_ACTIONS[runtime.host]}
                disabled={!quickActionsEnabled}
                onSelect={handleQuickAction}
              />
            </section>

            <div className="privacy-note">
              <Icon name="key" size={14} />
              <span>{privacyText}</span>
            </div>
          </section>
        ) : (
          <ChatMessages
            messages={messages}
            host={runtime.host}
            context={context}
            applyingKey={applyingKey}
            locating={locating}
            onApply={handleApply}
            onLocate={(message, candidates, primaryTarget) => {
              void handleLocate(message, candidates, primaryTarget);
            }}
            onRetry={handleRetry}
            onCopy={handleCopy}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </main>

      <Composer
        value={draft}
        onChange={setDraft}
        onSubmit={() => handleSend()}
        onStop={handleStop}
        streaming={isStreaming}
        disabled={false}
        contextIncluded={contextIncluded}
        maxLength={config.limits.messageChars}
        placeholder={COMPOSER_PLACEHOLDER[runtime.host]}
        inputRef={inputRef}
        images={pendingImages}
        onAddImages={handleAttachImages}
        onRemoveImage={handleRemoveImage}
      />

      <SettingsPanel
        open={settingsOpen}
        config={config}
        preferences={preferences}
        autoOpen={autoOpen}
        autoOpenSupported={!runtime.isDemo}
        onClose={closeSettings}
        onSave={handleSaveSettings}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        busy={Boolean(applyingKey)}
        onCancel={cancelPendingAction}
        onConfirm={handleConfirmWrite}
      />

      {toast ? (
        <div className="toast-region" aria-live="polite">
          <div className={`toast toast-${toast.tone}`} role="status" key={toast.id}>
            <span className="toast-icon">
              <Icon name={toast.tone === 'success' ? 'check' : toast.tone === 'error' ? 'alert' : 'info'} size={16} />
            </span>
            <span>{toast.message}</span>
            <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="关闭提示">
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
