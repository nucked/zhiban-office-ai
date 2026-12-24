import { useEffect } from 'react';
import { Icon } from './Icon';

interface ConfirmDialogProps {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({ open, busy, onCancel, onConfirm }: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="overlay confirm-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-description">
        <div className="confirm-icon">
          <Icon name="table" size={20} />
        </div>
        <h2 id="confirm-title">写入当前选区？</h2>
        <p id="confirm-description">
          即将把回答整理成表格，从当前选区的左上角开始写入。若目标单元格中已有内容，将被覆盖。
        </p>
        <div className="confirm-actions">
          <button type="button" className="button ghost" onClick={onCancel} disabled={busy} autoFocus>
            取消
          </button>
          <button type="button" className="button primary" onClick={onConfirm} disabled={busy} data-testid="confirm-write">
            {busy ? <span className="mini-spinner light" aria-hidden="true" /> : <Icon name="check" size={16} />}
            确认写入
          </button>
        </div>
      </div>
    </div>
  );
}
