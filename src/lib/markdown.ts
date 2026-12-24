/**
 * 这些纯函数负责把模型的 Markdown 回答转换为 Office 可用的结构。
 * 它们不依赖 DOM，方便单元测试，也避免使用 innerHTML。
 */

export interface MatrixResult {
  matrix: string[][];
  source: 'table' | 'text';
  truncated: boolean;
}

export interface SlideSpec {
  title: string;
  body: string;
}

export interface SlideDeck {
  slides: SlideSpec[];
  truncated: boolean;
}

const MAX_MATRIX_ROWS = 400;
const MAX_MATRIX_COLS = 40;
const MAX_MATRIX_CELLS = 10_000;
const MAX_SLIDES = 12;
const MAX_TITLE_CHARS = 70;
const MAX_BODY_LINES = 14;
const MAX_BODY_CHARS = 1_600;

export function normalizeNewlines(input: string): string {
  return input.replace(/\r\n?/g, '\n');
}

function charLength(value: string): number {
  return Array.from(value).length;
}

function clipChars(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : value;
}

export function stripInlineMarkdown(input: string): string {
  let text = input;
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, url: string) =>
    label === url ? label : `${label}（${url}）`,
  );
  text = text.replace(/`([^`]*)`/g, '$1');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/\*\*(.*?)\*\*/g, '$1');
  text = text.replace(/__(.*?)__/g, '$1');
  text = text.replace(/~~(.*?)~~/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,;:!?，。；：！？])/g, '$1$2');
  return text;
}

export function splitTableRow(line: string): string[] {
  let inner = line.trim();
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let index = 0; index < inner.length; index += 1) {
    const character = inner[index];
    if (character === '\\' && inner[index + 1] === '|') {
      current += '|';
      index += 1;
    } else if (character === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isFence(line: string): boolean {
  return /^\s*```/.test(line);
}

function looksLikeTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length > 1 && trimmed.includes('|');
}

export function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell.replace(/\s+/g, '')));
}

function cleanCell(value: string): string {
  return stripInlineMarkdown(value)
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function padAndLimitMatrix(rows: string[][]): { matrix: string[][]; truncated: boolean } {
  let truncated = false;
  let cleanRows = rows.filter((row) => row.length > 0);
  if (cleanRows.length === 0) return { matrix: [], truncated: false };

  let columnCount = Math.max(...cleanRows.map((row) => row.length));
  if (columnCount > MAX_MATRIX_COLS) {
    columnCount = MAX_MATRIX_COLS;
    truncated = true;
  }
  let rowLimit = Math.min(cleanRows.length, MAX_MATRIX_ROWS, Math.max(1, Math.floor(MAX_MATRIX_CELLS / columnCount)));
  if (rowLimit < cleanRows.length) {
    truncated = true;
    cleanRows = cleanRows.slice(0, rowLimit);
  }
  const matrix = cleanRows.map((row) => {
    const next = row.slice(0, columnCount).map((cell) => cell ?? '');
    while (next.length < columnCount) next.push('');
    return next;
  });
  return { matrix, truncated };
}

function findFirstTable(lines: string[]): { header: string[]; rows: string[][] } | null {
  let inFence = false;
  for (let index = 0; index < lines.length - 1; index += 1) {
    const line = lines[index];
    if (isFence(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!looksLikeTableRow(line) || !isTableSeparator(lines[index + 1])) continue;

    const header = splitTableRow(line).map(cleanCell);
    const rows: string[][] = [];
    for (let rowIndex = index + 2; rowIndex < lines.length; rowIndex += 1) {
      const rowLine = lines[rowIndex];
      if (isFence(rowLine) || !looksLikeTableRow(rowLine)) break;
      rows.push(splitTableRow(rowLine).map(cleanCell));
    }
    return { header, rows };
  }
  return null;
}

/**
 * 将回答转换成可写入 Excel 的矩形数据。若存在 Markdown 表格则优先使用第一张表，
 * 否则按行拆成单列，并保留 Tab 分隔的列。
 */
export function parseMatrixFromMarkdown(markdown: string): MatrixResult {
  const lines = normalizeNewlines(markdown).split('\n');
  const table = findFirstTable(lines);
  if (table) {
    const rawRows = [table.header, ...table.rows];
    const result = padAndLimitMatrix(rawRows);
    if (result.matrix.length === 0) throw new Error('回答中没有可写入表格的数据。');
    return { ...result, source: 'table' };
  }

  const rows: string[][] = [];
  let inFence = false;
  for (const line of lines) {
    if (isFence(line)) {
      inFence = !inFence;
      continue;
    }
    if (!line.trim()) continue;
    if (!inFence && isTableSeparator(line)) continue;

    if (inFence) {
      rows.push([line.trimEnd()]);
      continue;
    }

    if (line.includes('\t')) {
      rows.push(line.split('\t').map(cleanCell));
      continue;
    }

    let cleaned = line.trim();
    cleaned = cleaned.replace(/^#{1,6}\s+/, '');
    cleaned = cleaned.replace(/^>\s?/, '');
    cleaned = cleaned.replace(/^[-*+]\s+/, '• ');
    cleaned = cleanCell(cleaned);
    if (cleaned) rows.push([cleaned]);
  }

  const result = padAndLimitMatrix(rows);
  if (result.matrix.length === 0) throw new Error('回答中没有可写入表格的数据。');
  return { ...result, source: 'text' };
}

/** 把二维数组转成易读的上下文文本（TSV），供模型理解表格结构。 */
export function matrixToContext(matrix: unknown[][], maxRows: number, maxCols: number): string {
  const rows = matrix.slice(0, maxRows);
  return rows
    .map((row) =>
      row
        .slice(0, maxCols)
        .map((cell) => {
          if (cell === null || cell === undefined) return '';
          return String(cell).replace(/\s+/g, ' ').trim();
        })
        .join('\t'),
    )
    .filter((line) => line.replace(/\t/g, '').trim().length > 0)
    .join('\n');
}

function stripSlideLine(line: string): string {
  let text = line.trim();
  text = text.replace(/^>\s?/, '');
  text = text.replace(/^[-*+]\s+/, '• ');
  text = text.replace(/^(\d+)[.)]\s+/, '$1. ');
  return stripInlineMarkdown(text).trim();
}

function formatSlideBody(rawLines: string[]): string {
  const output: string[] = [];
  let inFence = false;
  for (const rawLine of rawLines) {
    if (isFence(rawLine)) {
      inFence = !inFence;
      continue;
    }
    const line = rawLine.trim();
    if (!line) continue;
    if (!inFence && /^#{3,6}\s+/.test(line)) {
      output.push(`• ${stripInlineMarkdown(line.replace(/^#{3,6}\s+/, ''))}`);
      continue;
    }
    if (inFence) {
      output.push(line);
      continue;
    }
    if (isTableSeparator(line)) continue;
    if (looksLikeTableRow(line)) {
      const cells = splitTableRow(line).map(cleanCell).filter(Boolean);
      if (cells.length > 0) output.push(`• ${cells.join(' · ')}`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) continue;
    if (/^#{1,2}\s+/.test(line)) continue;
    const cleaned = stripSlideLine(line);
    if (cleaned) output.push(cleaned);
  }

  if (output.length > MAX_BODY_LINES) {
    output.length = MAX_BODY_LINES;
    output[MAX_BODY_LINES - 1] = `${output[MAX_BODY_LINES - 1].replace(/…$/, '')}…`;
  }
  return clipChars(output.join('\n'), MAX_BODY_CHARS);
}

function headingTitle(line: string): string {
  return stripInlineMarkdown(line.replace(/^#{1,2}\s+/, '').replace(/\s+#+\s*$/, '')).trim();
}

/**
 * 把 Markdown 回答拆成幻灯片。支持标准格式（## 标题 + - 要点），也兼容
 * 没有标题的纯文本或使用 --- 分页的大纲。
 */
export function parseSlideDeck(markdown: string): SlideDeck {
  const normalized = normalizeNewlines(markdown);
  const withoutOuterFence = normalized.replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i, '$1');
  const lines = withoutOuterFence.split('\n');
  const hasHeadings = lines.some((line) => /^#{1,2}\s+\S/.test(line));
  const sections: Array<{ title: string; lines: string[] }> = [];

  if (hasHeadings) {
    const leading: string[] = [];
    let current: { title: string; lines: string[] } | null = null;
    for (const line of lines) {
      if (/^#{1,2}\s+\S/.test(line)) {
        current = { title: headingTitle(line), lines: [] };
        sections.push(current);
      } else if (current) {
        current.lines.push(line);
      } else {
        leading.push(line);
      }
    }
    const leadingBody = formatSlideBody(leading);
    if (leadingBody) sections.unshift({ title: '概览', lines: leading });
  } else {
    const chunks: string[][] = [[]];
    for (const line of lines) {
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        chunks.push([]);
      } else {
        chunks[chunks.length - 1].push(line);
      }
    }
    for (const chunk of chunks) {
      const firstIndex = chunk.findIndex((line) => line.trim());
      if (firstIndex < 0) continue;
      const first = stripInlineMarkdown(chunk[firstIndex].replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, '')).trim();
      if (!first) continue;
      sections.push({ title: first, lines: chunk.slice(firstIndex + 1) });
    }
  }

  const slides: SlideSpec[] = [];
  for (const section of sections) {
    const title = clipChars(section.title.replace(/^["“”']|["“”']$/g, '').trim() || 'Untitled', MAX_TITLE_CHARS);
    slides.push({ title, body: formatSlideBody(section.lines) });
  }
  if (slides.length === 0) throw new Error('回答中没有可生成幻灯片的内容。');
  const truncated = slides.length > MAX_SLIDES;
  return { slides: slides.slice(0, MAX_SLIDES), truncated };
}

/** 将 Markdown 回答转为适合插入 Word 的纯文本，保留标题、列表、表格与代码内容。 */
export function markdownToPlainText(markdown: string): string {
  const lines = normalizeNewlines(markdown).split('\n');
  const output: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (isFence(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      output.push(line.trimEnd());
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      output.push('');
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      output.push('');
      continue;
    }
    if (looksLikeTableRow(trimmed)) {
      if (isTableSeparator(trimmed)) continue;
      output.push(splitTableRow(trimmed).map((cell) => stripInlineMarkdown(cell).replace(/\s+/g, ' ').trim()).join('\t'));
      continue;
    }
    let cleaned = trimmed.replace(/^#{1,6}\s+/, '').replace(/^>\s?/, '');
    cleaned = cleaned.replace(/^[-*+]\s+/, '• ');
    output.push(stripInlineMarkdown(cleaned));
  }
  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function clipText(value: string, maxChars: number): string {
  return charLength(value) > maxChars ? clipChars(value, maxChars) : value;
}
