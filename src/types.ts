export type Host = 'word' | 'excel' | 'powerpoint';

export type ContextKind = 'selection' | 'document' | 'sheet' | 'slide' | 'none';

export interface DocContext {
  host: Host;
  kind: ContextKind;
  title: string;
  detail: string;
  fileName: string;
  text: string;
  hasSelection: boolean;
  loadedAt: number;
  error?: string;
}

export interface ChatImage {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
}

export type OfficeAction =
  | 'word-insert'
  | 'word-replace'
  | 'excel-new-sheet'
  | 'excel-write-selection'
  | 'ppt-new-slides';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'streaming' | 'done' | 'stopped' | 'error';
  error?: string;
  errorCode?: string;
  /** 生成这条回答时实际发送给模型的文档上下文快照（用于验证引文）。 */
  contextText?: string;
  /** 这条回答是否针对用户的校对/查错请求生成。 */
  isProofreading?: boolean;
  /** 用户随这条消息附带的截图/图片（只用于界面展示，历史记录只发送文字）。 */
  images?: ChatImage[];
  createdAt: number;
}

export interface ServerLimits {
  contextChars: number;
  messageChars: number;
  baseUrlChars?: number;
}

export interface ServerConfig {
  defaultModel: string;
  baseUrl: string;
  serverKeyConfigured: boolean;
  mock: boolean;
  limits: ServerLimits;
}

export type IconName =
  | 'logo'
  | 'spark'
  | 'document'
  | 'image'
  | 'pen'
  | 'expand'
  | 'translate'
  | 'chart'
  | 'sigma'
  | 'table'
  | 'slides'
  | 'list'
  | 'scissors'
  | 'mic'
  | 'plus'
  | 'settings'
  | 'close'
  | 'send'
  | 'stop'
  | 'copy'
  | 'check'
  | 'insert'
  | 'replace'
  | 'refresh'
  | 'chevron'
  | 'trash'
  | 'key'
  | 'alert'
  | 'info'
  | 'clipboard'
  | 'arrowDown'
  | 'retry'
  | 'locate';

export interface QuickAction {
  id: string;
  label: string;
  hint: string;
  prompt: string;
  icon: IconName;
}

export interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}
