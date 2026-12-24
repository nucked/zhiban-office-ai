import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  extractLocatePlan,
  filterGroundedCandidates,
  hastToPlainText,
} from '../lib/locate';
import { Icon } from './Icon';

interface MarkdownViewProps {
  content: string;
  onLocate?: (candidates: string[], primaryTarget: string) => void;
  locatingTarget?: string | null;
  locateDisabled?: boolean;
  /** 生成这条回答时实际使用的文档上下文，用于验证引文是否真实存在。 */
  contextText?: string;
  /** 宿主界面名称，如“Word 文档”“Excel 工作表”“PowerPoint 演示文稿”。 */
  locateLabel?: string;
  /** 只有校对类回答才把未核对的引文标成“原文未找到”。 */
  isProofreadingAnswer?: boolean;
}

export function MarkdownView({
  content,
  onLocate,
  locatingTarget = null,
  locateDisabled = false,
  contextText,
  locateLabel = 'Office 内容',
  isProofreadingAnswer = false,
}: MarkdownViewProps) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="table-scroll">
              <table>{children}</table>
            </div>
          ),
          li: ({ node, children }) => {
            if (!onLocate) return <li>{children}</li>;
            const plan = extractLocatePlan(hastToPlainText(node));
            if (plan.kind === 'none' || plan.candidates.length === 0) return <li>{children}</li>;

            let candidates = plan.candidates;
            if (plan.kind === 'quote' && contextText) {
              candidates = filterGroundedCandidates(plan.candidates, contextText);
              if (candidates.length === 0) {
                // 分析/总结类回答中也可能出现“短日期”这类格式术语的引号；
                // 它们不是校对条目，不应显示“原文未找到”的警告。
                if (!isProofreadingAnswer) return <li>{children}</li>;
                return (
                  <li>
                    {children}
                    <span
                      className="locate-missing"
                      title="模型引用的原文不在生成回答时使用的上下文中，可能是识别有误、内容已修改或上下文被截断；请人工核对。"
                      data-testid="locate-missing"
                    >
                      <Icon name="alert" size={12} />
                      原文未找到
                    </span>
                  </li>
                );
              }
            }

            const primary = candidates[0];
            const isLocating = locatingTarget === primary;
            const actionLabel = plan.kind === 'clause' ? '定位条款' : '定位';
            return (
              <li>
                {children}
                <button
                  type="button"
                  className="locate-inline-button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onLocate(candidates, primary);
                  }}
                  disabled={locateDisabled || isLocating}
                  title={
                    plan.kind === 'clause'
                      ? `在 ${locateLabel} 中定位到条款：${primary}`
                      : `在 ${locateLabel} 中定位：${primary}`
                  }
                  aria-label={`在 ${locateLabel} 中定位：${primary}`}
                  data-testid="locate-button"
                  data-locate-target={primary}
                >
                  {isLocating ? (
                    <span className="mini-spinner" aria-hidden="true" />
                  ) : (
                    <Icon name="locate" size={13} />
                  )}
                  {isLocating ? '定位中…' : actionLabel}
                </button>
              </li>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
