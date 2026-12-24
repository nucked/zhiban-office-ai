/**
 * 从模型的校对/审阅类列表项中提取可以在 Word 里搜索定位的原文片段。
 * 这些函数不依赖 DOM 或 Office.js，方便单元测试。
 */

interface HastNodeLike {
  type?: string;
  tagName?: string;
  value?: string;
  children?: HastNodeLike[];
}

interface QuoteSpan {
  raw: string;
  start: number;
  end: number;
}

const MAX_CANDIDATES = 8;
const MIN_QUOTE_CHARS = 3;
const MAX_QUOTE_CHARS = 160;

const PROOFREADING_REQUEST_PATTERN =
  /(错别字|错字|校对|纠错|笔误|找错|查找错|检查[^。\n]{0,12}错|病句|标点[^。\n]{0,8}错)/;

/** 判断用户是否在请求校对/查错（与 server/prompts.mjs 的校对规则触发条件一致）。 */
export function isProofreadingRequest(text: string): boolean {
  return PROOFREADING_REQUEST_PATTERN.test(text);
}

// 这些词通常标志着“修改建议”的开始；之前的引文才是文档原文。
const SUGGESTION_MARKERS = [
  '→',
  '->',
  '=>',
  '⇒',
  '应改为',
  '应当改为',
  '建议改为',
  '建议将',
  '建议把',
  '建议添加',
  '建议补充',
  '建议删除',
  '建议删去',
  '建议统一',
  '建议核对',
  '建议确认',
  '建议明确',
  '建议统一为',
  '应统一为',
  '应统一',
  '统一为',
  '应修改为',
  '应调整为',
  '应更正为',
  '应订正为',
  '应补充',
  '应删除',
  '应添加',
  '应增加',
  '修改为',
  '调整为',
  '可改为',
  '可统一',
  '可调整为',
  '修正为',
  '订正为',
  '改为',
  '改成',
];

const ISSUE_HINT_PATTERN =
  /(应为|应改|改为|改成|建议|错|漏|多余|重复|矛盾|不一致|缺少|缺句|删除|补充|修正|笔误|不规范|核对|确认|统一|占位|未填)/;

const CLAUSE_PATTERN = /第[一二三四五六七八九十百千万零〇\d]+条(?:\s*\d+(?:\.\d+)*)?/;

const QUOTE_PATTERN = /“([^”\n]{2,240})”|「([^」\n]{2,240})」|『([^』\n]{2,240})』|"([^"\n]{2,240})"|`([^`\n]{2,240})`/g;

/** 把 react-markdown 传入的 hast 节点（列表项）转成纯文本。 */
export function hastToPlainText(node: unknown): string {
  if (Array.isArray(node)) return node.map((child) => hastToPlainText(child)).join('');
  if (!node || typeof node !== 'object') return '';
  const current = node as HastNodeLike;
  if (current.type === 'text') return typeof current.value === 'string' ? current.value : '';
  if (current.type === 'element' && current.tagName === 'br') return '\n';
  if (!Array.isArray(current.children)) return '';
  return current.children.map((child) => hastToPlainText(child)).join('');
}

function extractQuoteSpans(text: string): QuoteSpan[] {
  const spans: QuoteSpan[] = [];
  const pattern = new RegExp(QUOTE_PATTERN.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const raw = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? '';
    spans.push({ raw, start: match.index, end: match.index + match[0].length });
    if (match[0].length === 0) pattern.lastIndex += 1;
  }
  return spans;
}

function cleanQuoted(raw: string): string {
  let value = raw.replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
  // 省略号通常表示模型省略了一部分原文，不能直接拿整段去 Word 搜索。
  value = value.replace(/^(?:…+|\.{3,})\s*/, '').replace(/\s*(?:…+|\.{3,})$/, '').trim();
  value = value.replace(/^[，。；：、,.;:!?！？]+|[，。；：、,.;:!?！？]+$/g, '').trim();
  return value;
}

function findSuggestionCut(text: string, spans: QuoteSpan[]): number {
  let cut = text.length;
  for (const marker of SUGGESTION_MARKERS) {
    let from = 0;
    while (from <= text.length) {
      const index = text.indexOf(marker, from);
      if (index < 0) break;
      const insideQuote = spans.some((span) => index >= span.start && index < span.end);
      if (!insideQuote) {
        if (index < cut) cut = index;
        break;
      }
      from = index + marker.length;
    }
  }
  return cut;
}

function clauseCandidates(text: string): string[] {
  const match = text.match(CLAUSE_PATTERN);
  if (!match) return [];
  const full = match[0].replace(/\s+/g, ' ').trim();
  const baseMatch = full.match(/^第[一二三四五六七八九十百千万零〇\d]+条/);
  const result = [full];
  if (baseMatch && baseMatch[0] !== full) result.push(baseMatch[0]);
  return result;
}

export type LocateKind = 'quote' | 'clause' | 'none';

export interface LocatePlan {
  /** quote = 有原文引句；clause = 只能定位到条款编号；none = 不显示定位入口。 */
  kind: LocateKind;
  candidates: string[];
}

/**
 * 解析列表项，生成定位方案。
 * 例如：
 *   `1. **第五条 1.1（3）**：“履约保证金为本合价款总额的5%” → 应为“本合同价款总额”`
 * 返回 kind=quote，候选为 `履约保证金为本合价款总额的5%`。
 * 注意：有原文引句时不再暗中去搜索“第五条”——如果引文在文档中找不到，
 * 说明模型识别可能有误或文档已修改，应该明确提示用户而不是跳到条款标题。
 */
export function extractLocatePlan(itemText: string): LocatePlan {
  const text = itemText.replace(/\s+/g, ' ').trim();
  if (!text) return { kind: 'none', candidates: [] };

  const spans = extractQuoteSpans(text);
  const cut = findSuggestionCut(text, spans);
  let sourceSpans = spans;
  if (spans.length > 0 && cut < text.length) {
    const beforeCut = spans.filter((span) => span.start < cut);
    // 如果引文只出现在“建议改为……”之后，那是修改后的文字，不是原文档内容。
    sourceSpans = beforeCut;
  }

  const quoteCandidates: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const cleaned = value.replace(/\s+/g, ' ').trim();
    if (cleaned.length < MIN_QUOTE_CHARS || cleaned.length > MAX_QUOTE_CHARS) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key) || quoteCandidates.length >= MAX_CANDIDATES) return;
    seen.add(key);
    quoteCandidates.push(cleaned);
  };

  for (const span of sourceSpans) {
    const cleaned = cleanQuoted(span.raw);
    if (cleaned.length >= MIN_QUOTE_CHARS) {
      // 含省略号时，完整的引文通常搜不到；拆出较长的片段作为后续尝试。
      if (/(?:…+|\.{3,})/.test(cleaned)) {
        const parts = cleaned
          .split(/(?:…+|\.{3,})/)
          .map((part) => cleanQuoted(part))
          .filter((part) => part.length >= MIN_QUOTE_CHARS)
          .sort((a, b) => b.length - a.length);
        for (const part of parts.slice(0, 2)) push(part);
        // 保留完整引文作为最后尝试；即使带省略号搜不到也不会影响前面的片段。
        push(cleaned);
      } else {
        push(cleaned);
      }
    }
  }

  if (quoteCandidates.length > 0) return { kind: 'quote', candidates: quoteCandidates };

  // 没有原文引文时，只对明显属于校对建议且带有“第 X 条”的条目提供条款级定位。
  const clauses = clauseCandidates(text);
  if (clauses.length > 0 && ISSUE_HINT_PATTERN.test(text)) {
    return { kind: 'clause', candidates: clauses };
  }
  return { kind: 'none', candidates: [] };
}

export function extractLocateCandidates(itemText: string): string[] {
  return extractLocatePlan(itemText).candidates;
}

/** 归一化时忽略空白、标点与符号，与 Word 搜索的“忽略空格/标点”行为对齐。 */
export function normalizeForLocate(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

/**
 * 用模型回答时附带的文档上下文验证引文是否真实存在（忽略空格与标点）。
 * 找不到的引文不会被拿来定位，避免把模型的幻觉引文“定位”到条款标题上。
 */
export function filterGroundedCandidates(candidates: string[], contextText: string): string[] {
  const haystack = normalizeForLocate(contextText);
  if (!haystack) return [];
  return candidates.filter((candidate) => {
    const needle = normalizeForLocate(candidate);
    return needle.length >= 2 && haystack.includes(needle);
  });
}

/**
 * 生成 Word 搜索时依次尝试的查询串。
 *
 * Word 的 body.search 不会跨表格单元格或段落边界匹配一整句：
 * 例如模型把表格两列引用成 `传真/固话 0998--2592896`，而文档里其实是
 * 两个单元格。完整引句失败后，应改搜引文中较有辨识度的片段（如电话号码）。
 * 也兼容引文两端多出符号等引用差异。
 */
export function buildWordSearchQueries(candidates: string[]): string[] {
  const queries: string[] = [];
  const seen = new Set<string>();
  const add = (value: string) => {
    const cleaned = value.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 3 || cleaned.length > 200) return;
    if (normalizeForLocate(cleaned).length < 2) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key) || queries.length >= 24) return;
    seen.add(key);
    queries.push(cleaned);
  };
  const addWithCompact = (value: string) => {
    add(value);
    const compact = normalizeForLocate(value);
    if (compact.length >= 4 && compact !== value.toLowerCase()) add(compact);
  };

  for (const rawCandidate of candidates) {
    const candidate = rawCandidate.replace(/\s+/g, ' ').trim();
    if (!candidate) continue;

    // 1. 完整引文（忽略空格/标点后通常能直接命中）
    add(candidate);

    // 2. 去掉引文两端多余符号后的版本
    const trimmed = candidate.replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '').trim();
    if (trimmed && trimmed !== candidate) addWithCompact(trimmed);

    // 3. 空白分隔的片段：优先尝试最长、最有辨识度的片段（如表格另一列的号码）
    const tokens = candidate
      .split(/\s+/)
      .filter((token) => normalizeForLocate(token).length >= 5)
      .sort((a, b) => normalizeForLocate(b).length - normalizeForLocate(a).length);
    for (const token of tokens.slice(0, 4)) addWithCompact(token);

    // 4. 按句号/分号/冒号等拆成短句，适合跨段落或跨单元格的引文
    const segments = candidate
      .split(/[。；;！!？?]+/)
      .map((segment) => segment.trim())
      .filter(
        (segment) =>
          segment !== candidate && normalizeForLocate(segment).length >= 6,
      )
      .sort((a, b) => normalizeForLocate(b).length - normalizeForLocate(a).length);
    for (const segment of segments.slice(0, 3)) addWithCompact(segment);

    // 4b. 再按冒号拆出“标签：内容”里的长内容（例如“传真/固话：0998—2592896”）
    const colonParts = candidate
      .split(/[：:]+/)
      .map((part) => part.trim())
      .filter((part) => part !== candidate && normalizeForLocate(part).length >= 6)
      .sort((a, b) => normalizeForLocate(b).length - normalizeForLocate(a).length);
    for (const part of colonParts.slice(0, 4)) addWithCompact(part);

    // 5. 最后尝试去掉所有空格/标点/符号的紧凑版（处理多余符号等引用差异）
    const compact = normalizeForLocate(candidate);
    if (compact.length >= 4 && compact !== candidate.toLowerCase()) add(compact);

    if (queries.length >= 24) break;
  }
  return queries;
}

export interface LocateSearchTerm {
  /** 用于提示/校验的原始片段。 */
  term: string;
  /** 去掉空白、标点、符号并归一化后的匹配串。 */
  normalized: string;
}

/**
 * Excel / PowerPoint 的定位搜索词：同时使用原始引文、去符号/空格片段、
 * 空白词片段、分句片段与紧凑形式，按“完整引文优先”的顺序去重。
 */
export function buildLocateSearchTerms(candidates: string[]): LocateSearchTerm[] {
  const result: LocateSearchTerm[] = [];
  const seen = new Set<string>();
  const source = [...candidates, ...buildWordSearchQueries(candidates.slice(0, 8))];
  for (const term of source) {
    const normalized = normalizeForLocate(term);
    if (normalized.length < 2 || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push({ term: term.replace(/\s+/g, ' ').trim(), normalized });
  }
  return result;
}

/** 用于提示气泡的短标签，避免把整段长引用放进提示。 */
export function shortenLocateLabel(value: string, maxChars = 24): string {
  const chars = Array.from(value.replace(/\s+/g, ' ').trim());
  return chars.length > maxChars ? `${chars.slice(0, maxChars).join('')}…` : chars.join('');
}
