import type { ChatMessage, DocContext, Host, IconName, OfficeAction } from '../types';
import { BrandMark, Icon } from './Icon';
import { MarkdownView } from './MarkdownView';

interface HostAction {
  action: OfficeAction;
  label: string;
  icon: IconName;
  primary: boolean;
}

interface ChatMessagesProps {
  messages: ChatMessage[];
  host: Host;
  context: DocContext | null;
  applyingKey: string | null;
  locating: { messageId: string; target: string } | null;
  onApply: (message: ChatMessage, action: OfficeAction) => void;
  onLocate: (message: ChatMessage, candidates: string[], primaryTarget: string) => void;
  onRetry: (messageId: string) => void;
  onCopy: (text: string) => void;
  onOpenSettings: () => void;
}

function actionsForHost(host: Host, context: DocContext | null): HostAction[] {
  if (host === 'word') {
    const actions: HostAction[] = [
      { action: 'word-insert', label: '插入到文档', icon: 'insert', primary: true },
    ];
    if (context?.hasSelection) {
      actions.push({ action: 'word-replace', label: '替换选区', icon: 'replace', primary: false });
    }
    return actions;
  }
  if (host === 'excel') {
    return [
      { action: 'excel-new-sheet', label: '写入新工作表', icon: 'table', primary: true },
      { action: 'excel-write-selection', label: '写入所选区域', icon: 'replace', primary: false },
    ];
  }
  return [{ action: 'ppt-new-slides', label: '生成幻灯片', icon: 'slides', primary: true }];
}

const SETTINGS_ERROR_CODES = new Set([
  'MISSING_API_KEY',
  'INVALID_API_KEY',
  'UPSTREAM_AUTH',
  'UPSTREAM_NOT_FOUND',
  'MODEL_OUTPUT_TRUNCATED',
  'EMPTY_MODEL_RESPONSE',
]);

export function ChatMessages({
  messages,
  host,
  context,
  applyingKey,
  locating,
  onApply,
  onLocate,
  onRetry,
  onCopy,
  onOpenSettings,
}: ChatMessagesProps) {
  const hostActions = actionsForHost(host, context);
  const locateLabel =
    host === 'word' ? 'Word 文档' : host === 'excel' ? 'Excel 工作表' : 'PowerPoint 演示文稿';

  return (
    <div className="messages" role="log" aria-live="polite" aria-label="对话记录">
      {messages.map((message) => {
        if (message.role === 'user') {
          return (
            <div className="message user" key={message.id}>
              <div className="user-bubble">
                {message.images && message.images.length > 0 ? (
                  <div className="user-bubble-images" aria-label="随消息附带的图片">
                    {message.images.map((image) => (
                      <img
                        key={image.id}
                        src={image.dataUrl}
                        alt={`用户附带的图片：${image.name}`}
                        title={image.name}
                      />
                    ))}
                  </div>
                ) : null}
                {message.content ? <div className="user-bubble-text">{message.content}</div> : null}
              </div>
            </div>
          );
        }

        const isStreaming = message.status === 'streaming';
        const hasContent = Boolean(message.content.trim());
        return (
          <article className="message assistant" key={message.id} data-status={message.status}>
            <div className="assistant-avatar">
              <BrandMark size={26} />
            </div>
            <div className="assistant-main">
              <div className="assistant-name">
                智办 AI
                {message.status === 'stopped' ? <span className="status-pill">已停止</span> : null}
              </div>

              {hasContent ? (
                <div className={`assistant-content${isStreaming ? ' is-streaming' : ''}`}>
                  <MarkdownView
                    content={message.content}
                    onLocate={
                      !isStreaming
                        ? (candidates, primaryTarget) => onLocate(message, candidates, primaryTarget)
                        : undefined
                    }
                    locatingTarget={locating?.messageId === message.id ? locating.target : null}
                    locateDisabled={locating !== null}
                    contextText={message.contextText}
                    locateLabel={locateLabel}
                    isProofreadingAnswer={message.isProofreading}
                  />
                </div>
              ) : null}

              {isStreaming && !hasContent ? (
                <div className="thinking" aria-label="正在生成回答">
                  <span className="thinking-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  正在理解内容，组织回答…
                </div>
              ) : null}

              {message.status === 'error' ? (
                <div className="message-error" role="alert">
                  <div className="message-error-copy">
                    <Icon name="alert" size={15} />
                    <span>{message.error || '生成回答时发生错误，请重试。'}</span>
                  </div>
                  <div className="message-error-actions">
                    {message.errorCode && SETTINGS_ERROR_CODES.has(message.errorCode) ? (
                      <button type="button" className="text-button" onClick={onOpenSettings}>
                        检查设置
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => onRetry(message.id)}
                      data-testid="retry-button"
                    >
                      <Icon name="retry" size={13} />
                      重试
                    </button>
                  </div>
                </div>
              ) : null}

              {message.status === 'stopped' && !hasContent ? (
                <div className="message-stopped">已停止生成，可以重新提问或重试。</div>
              ) : null}

              {hasContent && !isStreaming ? (
                <div className="message-actions">
                  <button
                    type="button"
                    className="action-icon-button"
                    onClick={() => onCopy(message.content)}
                    title="复制 Markdown 回答"
                    aria-label="复制回答"
                  >
                    <Icon name="copy" size={15} />
                    <span>复制</span>
                  </button>
                  {hostActions.map((item) => {
                    const key = `${message.id}:${item.action}`;
                    const applying = applyingKey === key;
                    return (
                      <button
                        key={item.action}
                        type="button"
                        className={`action-button${item.primary ? ' primary' : ''}`}
                        disabled={Boolean(applyingKey)}
                        onClick={() => onApply(message, item.action)}
                        data-action={item.action}
                        data-testid={`apply-${item.action}`}
                        title={applying ? '正在写入 Office…' : item.label}
                      >
                        {applying ? <span className="mini-spinner" aria-hidden="true" /> : <Icon name={item.icon} size={15} />}
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}
