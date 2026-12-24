import { useEffect, useState } from 'react';
import type { DocContext } from '../types';
import { Icon } from './Icon';

interface ContextCardProps {
  context: DocContext | null;
  loading: boolean;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onRefresh: () => void;
  disabled: boolean;
}

export function ContextCard({
  context,
  loading,
  enabled,
  onEnabledChange,
  onRefresh,
  disabled,
}: ContextCardProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (context?.error) setExpanded(true);
  }, [context?.error]);

  const hasContext = Boolean(context?.text.trim());
  const active = hasContext && enabled;
  const icon = context?.host === 'excel' ? 'table' : context?.host === 'powerpoint' ? 'slides' : 'document';
  const title = loading && !context ? '正在读取当前内容…' : context?.title || '当前内容';
  const detail = loading && !context ? '连接 Office 并同步上下文' : context?.detail || '未读取到可用内容';
  const stateLabel = !hasContext ? '无上下文' : active ? '已带入' : '未带入';

  return (
    <section
      className={`context-card${active ? ' is-active' : ''}${context?.error ? ' has-error' : ''}${
        loading ? ' is-loading' : ''
      }`}
      aria-label="当前上下文"
    >
      <div className="context-row">
        <span className="context-icon">
          <Icon name={icon} size={17} />
        </span>
        <button
          type="button"
          className="context-summary"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          title={expanded ? '收起上下文预览' : '查看上下文预览'}
        >
          <span className="context-summary-copy">
            <span className="context-title">{title}</span>
            <span className="context-detail">{detail}</span>
          </span>
          <Icon name="chevron" size={15} className={`context-chevron${expanded ? ' is-open' : ''}`} />
        </button>
        <span className={`context-state${active ? ' is-on' : ''}`}>{stateLabel}</span>
        <label
          className="switch"
          title={hasContext ? '选择是否把当前内容随消息发送给模型' : '暂无可带入的上下文'}
        >
          <input
            type="checkbox"
            checked={active}
            disabled={disabled || !hasContext}
            onChange={(event) => onEnabledChange(event.target.checked)}
            aria-label="随消息带入当前上下文"
          />
          <span className="switch-track">
            <span className="switch-thumb" />
          </span>
        </label>
        <button
          type="button"
          className="icon-button context-refresh"
          onClick={onRefresh}
          disabled={disabled || loading}
          title="重新读取当前内容"
          aria-label="重新读取当前内容"
        >
          <Icon name="refresh" size={16} className={loading ? 'spin' : undefined} />
        </button>
      </div>

      {expanded && context ? (
        <div className="context-preview">
          {context.error ? (
            <div className="context-error" role="alert">
              <Icon name="alert" size={15} />
              <span>{context.error}</span>
            </div>
          ) : hasContext ? (
            <div className="context-preview-text">{context.text}</div>
          ) : (
            <p className="context-empty">
              没有读取到文字。你可以在文档中选中内容后点击刷新，或直接在下方输入问题。
            </p>
          )}
          <div className="context-preview-footer">
            <span className="context-file" title={context.fileName}>
              <Icon name="document" size={13} />
              {context.fileName}
            </span>
            <span className="context-meta">
              {context.loadedAt ? `更新于 ${new Date(context.loadedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : ''}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
