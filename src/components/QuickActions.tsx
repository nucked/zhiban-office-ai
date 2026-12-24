import type { QuickAction } from '../types';
import { Icon } from './Icon';

interface QuickActionsProps {
  actions: QuickAction[];
  disabled: boolean;
  onSelect: (prompt: string) => void;
}

export function QuickActions({ actions, disabled, onSelect }: QuickActionsProps) {
  return (
    <div className="quick-actions" aria-label="快捷操作">
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="quick-action"
          disabled={disabled}
          onClick={() => onSelect(action.prompt)}
          title={disabled ? '先读取到当前内容，再使用快捷操作' : action.prompt}
        >
          <span className="quick-icon">
            <Icon name={action.icon} size={18} />
          </span>
          <span className="quick-copy">
            <span className="quick-label">{action.label}</span>
            <span className="quick-hint">{action.hint}</span>
          </span>
          <span className="quick-arrow" aria-hidden="true">
            →
          </span>
        </button>
      ))}
    </div>
  );
}
