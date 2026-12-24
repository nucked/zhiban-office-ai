import { useEffect, useRef, type ChangeEvent, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import type { ChatImage } from '../types';
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGES } from '../lib/images';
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
  images: ChatImage[];
  onAddImages: (files: File[]) => void | Promise<void>;
  onRemoveImage: (imageId: string) => void;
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
  images,
  onAddImages,
  onRemoveImage,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = '0px';
    element.style.height = `${Math.min(Math.max(element.scrollHeight, 44), 152)}px`;
  }, [value, inputRef]);

  const canSubmit = Boolean(value.trim() || images.length > 0);

  function submitIfReady() {
    if (!streaming && !disabled && canSubmit) onSubmit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submitIfReady();
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) void onAddImages(files);
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData?.items ?? [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    if (files.length === 0) return;
    event.preventDefault();
    if (!streaming && !disabled) void onAddImages(files);
  }

  return (
    <div className="composer-wrap">
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          submitIfReady();
        }}
      >
        <div className="composer-box">
          {images.length > 0 ? (
            <div className="composer-attachments" aria-label="已添加的图片">
              {images.map((image) => (
                <div className="attachment-chip" key={image.id} title={`${image.name} · ${Math.ceil(image.size / 1024)} KB`}>
                  <img src={image.dataUrl} alt={`待发送图片：${image.name}`} />
                  <button
                    type="button"
                    className="attachment-remove"
                    onClick={() => onRemoveImage(image.id)}
                    aria-label={`移除图片 ${image.name}`}
                    title="移除图片"
                    disabled={streaming}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <textarea
            ref={inputRef}
            className="composer-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={placeholder}
            rows={1}
            maxLength={maxLength}
            disabled={disabled}
            aria-label="输入问题或编辑要求"
          />
          <div className="composer-toolbar">
            <div className="composer-tools">
              <span
                className={`context-indicator${contextIncluded ? ' is-on' : ''}`}
                title={contextIncluded ? '当前内容会随这条消息一起发送' : '当前内容不会随这条消息发送'}
              >
                <Icon name="document" size={13} />
                {contextIncluded ? '已带入上下文' : '未带上下文'}
              </span>
              <button
                type="button"
                className="attach-button"
                onClick={() => fileInputRef.current?.click()}
                disabled={streaming || disabled || images.length >= MAX_IMAGES}
                aria-label="添加图片或截图"
                title={`添加图片或截图（PNG / JPEG / WebP，最多 ${MAX_IMAGES} 张）`}
                data-testid="attach-image"
              >
                <Icon name="image" size={15} />
                图片
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept={`${ACCEPTED_IMAGE_TYPES.join(',')},.png,.jpg,.jpeg,.webp`}
                multiple
                hidden
                onChange={handleFileChange}
                data-testid="image-file-input"
              />
            </div>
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
                disabled={disabled || !canSubmit}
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
