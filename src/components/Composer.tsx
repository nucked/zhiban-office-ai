import { useEffect, type KeyboardEvent, type RefObject } from 'react';
import { Icon } from './Icon';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  streaming: boolean;
  disabled: boolean;
  contextIncluded: boolean;
  maxLength: number;
  placeholder: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  streaming,
  disabled,
  contextIncluded,
  maxLength,
  placeholder,
  inputRef,
}: ComposerProps) {
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = '0px';
    element.style.height = `${Math.min(Math.max(element.scrollHeight, 44), 152)}px`;
  }, [value, inputRef]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!streaming && !disabled && value.trim()) onSubmit();
  }

  return (
    <div className="composer-wrap">
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          if (!streaming && !disabled && value.trim()) onSubmit();
        }}
      >
        <div className="composer-box">
          <textarea
            ref={inputRef}
            className="composer-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            rows={1}
            maxLength={maxLength}
            disabled={disabled}
            aria-label="输入问题或编辑要求"
          />
          <div className="composer-toolbar">
            <span
              className={`context-indicator${contextIncluded ? ' is-on' : ''}`}
              title={contextIncluded ? '当前内容会随这条消息一起发送' : '当前内容不会随这条消息发送'}
            >
              <Icon name="document" size={13} />
              {contextIncluded ? '已带入上下文' : '未带上下文'}
            </span>
            {streaming ? (
              <button
                type="button"
                className="send-button is-stop"
                onClick={onStop}
                aria-label="停止生成"
                title="停止生成"
              >
                <Icon name="stop" size={17} />
              </button>
            ) : (
              <button
                type="submit"
                className="send-button"
                disabled={disabled || !value.trim()}
                aria-label="发送消息"
                title="发送消息"
                data-testid="send-button"
              >
                <Icon name="send" size={18} />
              </button>
            )}
          </div>
        </div>
        <div className="composer-foot">
          <span>Enter 发送 · Shift + Enter 换行</span>
          <span className="composer-disclaimer">AI 生成内容请核对</span>
        </div>
      </form>
    </div>
  );
}
