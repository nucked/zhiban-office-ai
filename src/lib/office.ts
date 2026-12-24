import type { ContextKind, DocContext, Host, OfficeAction } from '../types';
import { HOST_DEFAULT_FILE } from './actions';
import {
  markdownToPlainText,
  matrixToContext,
  parseMatrixFromMarkdown,
  parseSlideDeck,
} from './markdown';
import {
  buildLocateSearchTerms,
  buildWordSearchQueries,
  normalizeForLocate,
  shortenLocateLabel,
} from './locate';
import {
  readAutoOpenSetting,
  saveAutoOpenSetting,
  type AutoOpenSettingsLike,
} from './autoOpen';
import { mergeExcelDisplayMatrix } from './excelContext';

export interface OfficeActionResult {
  message: string;
}

export interface LocateResult {
  found: boolean;
  message: string;
}

export interface HostRuntime {
  readonly host: Host;
  readonly isDemo: boolean;
  setContextLimit(limit: number): void;
  getContext(): Promise<DocContext>;
  apply(text: string, action: OfficeAction): Promise<OfficeActionResult>;
  /** 当前文档是否已开启“打开时自动显示任务窗格”。 */
  getAutoOpen(): Promise<boolean>;
  /** 写入当前文档的自动打开设置（调用方负责提示用户保存文档）。 */
  setAutoOpen(enabled: boolean): Promise<void>;
  /** 在 Word 文档中按候选原文/条款编号依次搜索，选中并跳转到第一处匹配。 */
  locate(candidates: string[]): Promise<LocateResult>;
}

const DEFAULT_CONTEXT_LIMIT = 24_000;
const SELECTION_ROWS = 40;
const SELECTION_COLS = 12;
const SHEET_ROWS = 60;
const SHEET_COLS = 12;
const TEXT_SHAPE_TYPES = new Set(['TextBox', 'Placeholder', 'GeometricShape', 'Callout']);

const DEMO_FILES: Record<Host, string> = {
  word: '2026Q3_业务复盘.docx',
  excel: '2026Q3_业务数据.xlsx',
  powerpoint: '年度产品发布会.pptx',
};

const DEMO_TEXT: Record<Host, string> = {
  word: [
    '2026 年第三季度业务复盘',
    '',
    '本季度，公司实现营业收入 4,280 万元，同比增长 18.6%，高于年初制定的 15% 增长目标。其中，企业服务业务贡献了 62% 的新增收入，华东与华南区域表现最为突出。',
    '',
    '客户侧，续约率保持在 91%，但中小客户的首次续费周期有所延长。交付团队通过标准化实施模板，将平均上线周期从 28 天缩短至 19 天，客户满意度提升至 4.7 / 5。',
    '',
    '下一季度建议优先推进三件事：一是围绕制造业客户发布行业解决方案；二是建立中小客户续费预警机制；三是将实施模板扩展到跨境业务场景。需要关注的风险包括：大客户集中度较高，以及部分区域的新签回款周期拉长。',
  ].join('\n'),
  excel: [
    '产品\t区域\t季度营收(万元)\t同比增长',
    '星河 CRM\t华东\t1280\t24%',
    '星河 CRM\t华南\t920\t19%',
    '云帆分析\t华东\t760\t32%',
    '云帆分析\t华北\t540\t8%',
    '智联工单\t华南\t430\t15%',
    '智联工单\t西南\t210\t-6%',
  ].join('\n'),
  powerpoint: [
    '年度产品发布会 · 增长新引擎',
    '',
    '让每一份文档都会思考',
    '',
    '• 企业知识正在快速增长，但大量时间仍花在整理、改写与反复排版上',
    '• 员工需要的不是另一个聊天窗口，而是嵌入工作现场的智能助手',
    '• 智办 AI 将大模型能力带入 Word、Excel 和 PowerPoint',
    '• 从选中文字到插入成稿，只需要一次对话',
  ].join('\n'),
};

function normalizeHostName(value: unknown): Host | null {
  const text = String(value ?? '').toLowerCase();
  if (text === 'word') return 'word';
  if (text === 'excel') return 'excel';
  if (text === 'powerpoint') return 'powerpoint';
  return null;
}

function countChars(value: string): number {
  return Array.from(value).length;
}

function clampContext(raw: string, limit: number): { text: string; truncated: boolean } {
  const clean = raw
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const chars = Array.from(clean);
  if (chars.length <= limit) return { text: clean, truncated: false };

  const marker = '\n\n[内容过长，已截断]';
  const markerChars = Array.from(marker).length;
  if (limit <= markerChars) return { text: chars.slice(0, limit).join(''), truncated: true };
  return {
    text: `${chars.slice(0, limit - markerChars).join('').trimEnd()}${marker}`,
    truncated: true,
  };
}

function getFileName(host: Host): string {
  try {
    const url = Office.context?.document?.url;
    if (typeof url === 'string' && url.trim()) {
      const clean = decodeURIComponent(url.split(/[?#]/)[0]);
      const segment = clean.split(/[\\/]/).filter(Boolean).pop();
      if (segment && !/^https?:$/i.test(segment)) return segment;
    }
  } catch {
    // 某些宿主在受保护视图中不会提供 URL，使用默认名称即可。
  }
  return HOST_DEFAULT_FILE[host];
}

function baseContext(
  host: Host,
  overrides: Partial<DocContext> & Pick<DocContext, 'kind' | 'title' | 'detail' | 'text'>,
): DocContext {
  return {
    host,
    fileName: HOST_DEFAULT_FILE[host],
    hasSelection: false,
    loadedAt: Date.now(),
    ...overrides,
  };
}

function describeLimit(detail: string, truncated: boolean): string {
  return truncated ? `${detail}（已截断）` : detail;
}

async function readWordContext(limit: number): Promise<DocContext> {
  return Word.run(async (context) => {
    const selection = context.document.getSelection();
    selection.load('text');
    await context.sync();

    const selectionText = (selection.text || '').replace(/\r/g, '\n').trim();
    const hasSelection = selectionText.length > 0;
    let rawText = selectionText;
    let kind: ContextKind = hasSelection ? 'selection' : 'document';
    let title = hasSelection ? '当前选区' : '整篇文档';
    let detail = hasSelection ? `所选文字 · ${countChars(selectionText).toLocaleString()} 字` : '';

    if (!hasSelection) {
      const body = context.document.body;
      body.load('text');
      await context.sync();
      rawText = (body.text || '').replace(/\r/g, '\n');
      if (rawText.trim()) {
        detail = `整篇文档 · ${countChars(rawText.trim()).toLocaleString()} 字`;
      } else {
        kind = 'none';
        detail = '文档为空，暂无可用上下文';
      }
    }

    const clamped = clampContext(rawText, limit);
    return baseContext('word', {
      kind,
      title,
      detail: describeLimit(detail, clamped.truncated),
      fileName: getFileName('word'),
      text: clamped.text,
      hasSelection,
    });
  });
}

async function readExcelContext(limit: number): Promise<DocContext> {
  return Excel.run(async (context) => {
    const sheet = context.workbook.worksheets.getActiveWorksheet();
    const selection = context.workbook.getSelectedRange();
    const used = sheet.getUsedRangeOrNullObject();
    selection.load('address,rowCount,columnCount,rowIndex,columnIndex');
    used.load('address,rowCount,columnCount,rowIndex,columnIndex');
    await context.sync();

    let rawText = '';
    let kind: ContextKind = 'none';
    let title = '工作表';
    let detail = '工作表为空，暂无可用上下文';
    let truncated = false;

    if (selection.rowCount > 1 || selection.columnCount > 1) {
      const rows = Math.min(selection.rowCount, SELECTION_ROWS);
      const cols = Math.min(selection.columnCount, SELECTION_COLS);
      const range = sheet.getRangeByIndexes(selection.rowIndex, selection.columnIndex, rows, cols);
      range.load('values,text');
      await context.sync();
      rawText = matrixToContext(
        mergeExcelDisplayMatrix(range.values as unknown[][], range.text as unknown[][]),
        rows,
        cols,
      );
      title = '所选区域';
      detail = `${selection.address} · ${selection.rowCount} 行 × ${selection.columnCount} 列`;
      truncated = selection.rowCount > rows || selection.columnCount > cols;
      kind = rawText ? 'selection' : 'none';
    } else if (!used.isNullObject && used.rowCount > 0 && used.columnCount > 0) {
      const rows = Math.min(used.rowCount, SHEET_ROWS);
      const cols = Math.min(used.columnCount, SHEET_COLS);
      const range = sheet.getRangeByIndexes(used.rowIndex, used.columnIndex, rows, cols);
      range.load('values,text');
      await context.sync();
      rawText = matrixToContext(
        mergeExcelDisplayMatrix(range.values as unknown[][], range.text as unknown[][]),
        rows,
        cols,
      );
      title = '工作表数据';
      detail = `已用区域 ${used.address} · ${used.rowCount} 行 × ${used.columnCount} 列`;
      truncated = used.rowCount > rows || used.columnCount > cols;
      kind = rawText ? 'sheet' : 'none';
    }

    const clamped = clampContext(rawText, limit);
    return baseContext('excel', {
      kind,
      title,
      detail: describeLimit(detail, clamped.truncated || truncated),
      fileName: getFileName('excel'),
      text: clamped.text,
      hasSelection: false,
    });
  });
}

async function readPowerPointContext(limit: number): Promise<DocContext> {
  return PowerPoint.run(async (context) => {
    const presentation = context.presentation;
    const selected = presentation.getSelectedSlides();
    selected.load('items/index,items/id');
    await context.sync();

    let slide = selected.items[0];
    let fromSelection = true;
    if (!slide) {
      const allSlides = presentation.slides;
      allSlides.load('items/index,items/id');
      await context.sync();
      slide = allSlides.items[0];
      fromSelection = false;
    }

    if (!slide) {
      return baseContext('powerpoint', {
        kind: 'none',
        title: '当前幻灯片',
        detail: '演示文稿中还没有幻灯片',
        fileName: getFileName('powerpoint'),
        text: '',
      });
    }

    const shapes = slide.shapes;
    shapes.load('items/name,items/type,items/id');
    await context.sync();
    const textShapes = shapes.items.filter((shape) => TEXT_SHAPE_TYPES.has(String(shape.type)));
    for (const shape of textShapes) {
      shape.textFrame.textRange.load('text');
    }
    if (textShapes.length > 0) await context.sync();

    const rawText = textShapes
      .map((shape) => (shape.textFrame.textRange.text || '').replace(/\r/g, '\n').trim())
      .filter(Boolean)
      .join('\n\n');
    const clamped = clampContext(rawText, limit);
    const position = fromSelection ? `第 ${slide.index + 1} 页` : '第 1 页（未选择幻灯片）';
    const shapeInfo = `${textShapes.length} 个文本形状`;
    const detail = rawText.trim()
      ? `${position} · ${shapeInfo}`
      : `${position} · ${shapeInfo} · 未读取到文字`;

    return baseContext('powerpoint', {
      kind: rawText.trim() ? 'slide' : 'none',
      title: '当前幻灯片',
      detail: describeLimit(detail, clamped.truncated),
      fileName: getFileName('powerpoint'),
      text: clamped.text,
    });
  });
}

function formatSheetName(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `AI 输出 ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function applyWord(text: string, action: OfficeAction): Promise<OfficeActionResult> {
  if (action !== 'word-insert' && action !== 'word-replace') {
    throw new Error('不支持的 Word 操作。');
  }
  const body = markdownToPlainText(text);
  if (!body) throw new Error('回答中没有可插入的内容。');

  await Word.run(async (context) => {
    const selection = context.document.getSelection();
    selection.load('text');
    await context.sync();

    if (action === 'word-replace') {
      selection.insertText(body, Word.InsertLocation.replace);
    } else if ((selection.text || '').trim()) {
      selection.insertText(`\n${body}\n`, Word.InsertLocation.after);
    } else {
      selection.insertText(body, Word.InsertLocation.after);
    }
    await context.sync();
  });

  return { message: action === 'word-replace' ? '已替换所选文字' : '已插入到文档' };
}

async function locateInWord(candidates: string[]): Promise<LocateResult> {
  const queries = buildWordSearchQueries(candidates.slice(0, 8));
  if (queries.length === 0) return { found: false, message: '没有可定位的原文片段。' };

  let result: LocateResult = {
    found: false,
    message: '未在当前 Word 文档中找到对应原文，内容可能已被修改，或来自其他文档。',
  };
  try {
    await Word.run(async (context) => {
      for (const candidate of queries) {
        const query = candidate;
        const results = context.document.body.search(query, {
          ignorePunct: true,
          ignoreSpace: true,
          matchCase: false,
          matchWholeWord: false,
          matchPrefix: false,
          matchSuffix: false,
          matchWildcards: false,
        });
        results.load('items');
        await context.sync();
        if (results.items.length === 0) continue;

        const match = results.items[0];
        // select() 会选中并让 Word UI 导航到该范围（自动滚动到可见位置）。
        match.select();
        await context.sync();
        const extra = results.items.length > 1 ? `（共 ${results.items.length} 处，已跳到第 1 处）` : '';
        result = {
          found: true,
          message: `已定位到「${shortenLocateLabel(query)}」${extra}`,
        };
        return;
      }
    });
  } catch (error) {
    return { found: false, message: toUserFacingOfficeError(error) };
  }
  return result;
}

async function locateInExcel(candidates: string[]): Promise<LocateResult> {
  const terms = buildLocateSearchTerms(candidates);
  if (terms.length === 0) return { found: false, message: '没有可定位的原文片段。' };
  const queries = buildWordSearchQueries(candidates.slice(0, 8));
  const nativeFindSupported =
    typeof Office === 'undefined' ||
    !Office.context?.requirements?.isSetSupported ||
    Office.context.requirements.isSetSupported('ExcelApi', '1.9');
  let result: LocateResult = {
    found: false,
    message: '未在当前工作簿中找到对应内容，内容可能已被修改，或来自其他工作表。',
  };
  try {
    await Excel.run(async (context) => {
      const sheets = context.workbook.worksheets;
      sheets.load('items/name,items/id,items/visibility');
      const active = sheets.getActiveWorksheet();
      active.load('name,visibility');
      await context.sync();

      // 优先搜索当前活动工作表，再搜索其他可见工作表。
      const ordered = [active, ...sheets.items.filter((sheet) => sheet.name !== active.name)];
      for (const sheet of ordered) {
        if (String(sheet.visibility) !== 'Visible') continue;
        const used = sheet.getUsedRangeOrNullObject();
        used.load('address,rowCount,columnCount');
        await context.sync();
        if (used.isNullObject || used.rowCount === 0 || used.columnCount === 0) continue;

        // 1) 原生 Worksheet.find：对完整引句/高辨识度片段直接搜索整个已用区域。
        if (nativeFindSupported) {
          for (const query of queries.slice(0, 10)) {
            const found = used.findOrNullObject(query, {
              completeMatch: false,
              matchCase: false,
            });
            found.load('address');
            await context.sync();
            if (found.isNullObject) continue;
            sheet.activate();
            await context.sync();
            found.select();
            await context.sync();
            result = {
              found: true,
              message: `已定位到 Excel 单元格 ${found.address}（匹配「${shortenLocateLabel(query)}」）`,
            };
            return;
          }
        }

        // 2) 对中等大小的已用区域做归一化扫描：处理空格、标点、全半角差异。
        if (used.rowCount * used.columnCount <= 60_000) {
          used.load('values');
          await context.sync();
          const values = used.values as unknown[][];
          for (let rowIndex = 0; rowIndex < values.length; rowIndex += 1) {
            const row = values[rowIndex] ?? [];
            for (let columnIndex = 0; columnIndex < row.length; columnIndex += 1) {
              const raw = row[columnIndex];
              if (raw === null || raw === undefined || raw === '') continue;
              const normalizedCell = normalizeForLocate(String(raw));
              if (!normalizedCell) continue;
              const matched = terms.find((item) => normalizedCell.includes(item.normalized));
              if (!matched) continue;
              const cell = used.getCell(rowIndex, columnIndex);
              cell.load('address');
              await context.sync();
              sheet.activate();
              await context.sync();
              cell.select();
              await context.sync();
              result = {
                found: true,
                message: `已定位到 Excel 单元格 ${cell.address}（匹配「${shortenLocateLabel(matched.term)}」）`,
              };
              return;
            }
          }
        }
      }
    });
  } catch (error) {
    return { found: false, message: toUserFacingOfficeError(error) };
  }
  return result;
}

async function locateInPowerPoint(candidates: string[]): Promise<LocateResult> {
  const terms = buildLocateSearchTerms(candidates);
  if (terms.length === 0) return { found: false, message: '没有可定位的原文片段。' };
  if (
    typeof Office !== 'undefined' &&
    Office.context?.requirements?.isSetSupported &&
    !Office.context.requirements.isSetSupported('PowerPointApi', '1.5')
  ) {
    return {
      found: false,
      message: '当前 PowerPoint 版本不支持自动选择幻灯片与文本框，请升级 Office 后重试。',
    };
  }
  let result: LocateResult = {
    found: false,
    message: '未在当前演示文稿中找到对应文字，内容可能已被修改，或来自其他幻灯片。',
  };
  try {
    await PowerPoint.run(async (context) => {
      const presentation = context.presentation;
      const slides = presentation.slides;
      slides.load('items/id,items/index');
      await context.sync();

      let activeIndex = -1;
      try {
        const selected = presentation.getSelectedSlides();
        selected.load('items/index');
        await context.sync();
        if (selected.items.length > 0) activeIndex = selected.items[0].index;
      } catch {
        // 某些视图没有“选中幻灯片”，从头搜索即可。
      }
      const ordered =
        activeIndex >= 0
          ? [
              ...slides.items.filter((slide) => slide.index === activeIndex),
              ...slides.items.filter((slide) => slide.index !== activeIndex),
            ]
          : slides.items;

      for (const slide of ordered) {
        const shapes = slide.shapes;
        shapes.load('items/id,items/name,items/type');
        await context.sync();
        const textShapes = shapes.items.filter((shape) => TEXT_SHAPE_TYPES.has(String(shape.type)));
        if (textShapes.length === 0) continue;
        for (const shape of textShapes) shape.textFrame.textRange.load('text');
        await context.sync();

        for (const shape of textShapes) {
          const normalizedShape = normalizeForLocate(shape.textFrame.textRange.text || '');
          if (!normalizedShape) continue;
          const matched = terms.find((item) => normalizedShape.includes(item.normalized));
          if (!matched) continue;
          presentation.setSelectedSlides([slide.id]);
          await context.sync();
          slide.setSelectedShapes([shape.id]);
          await context.sync();
          result = {
            found: true,
            message: `已定位到第 ${slide.index + 1} 页的文本框（匹配「${shortenLocateLabel(matched.term)}」）`,
          };
          return;
        }
      }
    });
  } catch (error) {
    return { found: false, message: toUserFacingOfficeError(error) };
  }
  return result;
}

async function applyExcel(text: string, action: OfficeAction): Promise<OfficeActionResult> {
  if (action !== 'excel-new-sheet' && action !== 'excel-write-selection') {
    throw new Error('不支持的 Excel 操作。');
  }
  const parsed = parseMatrixFromMarkdown(text);
  const { matrix } = parsed;
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  if (rows === 0 || cols === 0) throw new Error('回答中没有可写入表格的数据。');

  if (action === 'excel-new-sheet') {
    const sheetName = formatSheetName(new Date());
    await Excel.run(async (context) => {
      const sheet = context.workbook.worksheets.add(sheetName);
      sheet.getRangeByIndexes(0, 0, rows, cols).values = matrix;
      sheet.activate();
      await context.sync();
    });
    const suffix = parsed.truncated ? '（内容较长，仅写入前一部分）' : '';
    return { message: `已写入新工作表「${sheetName}」 · ${rows} 行 × ${cols} 列${suffix}` };
  }

  await Excel.run(async (context) => {
    const sheet = context.workbook.worksheets.getActiveWorksheet();
    const selection = context.workbook.getSelectedRange();
    selection.load('rowIndex,columnIndex');
    await context.sync();
    sheet.getRangeByIndexes(selection.rowIndex, selection.columnIndex, rows, cols).values = matrix;
    await context.sync();
  });
  return { message: `已写入当前选区 · ${rows} 行 × ${cols} 列` };
}

async function applyPowerPoint(text: string, action: OfficeAction): Promise<OfficeActionResult> {
  if (action !== 'ppt-new-slides') throw new Error('不支持的 PowerPoint 操作。');
  if (
    typeof Office !== 'undefined' &&
    Office.context?.requirements?.isSetSupported &&
    !Office.context.requirements.isSetSupported('PowerPointApi', '1.4')
  ) {
    throw new Error('当前 PowerPoint 版本不支持自动生成文本框，请升级 Office 后重试。');
  }
  const deck = parseSlideDeck(text);

  await PowerPoint.run(async (context) => {
    const presentation = context.presentation;
    const slides = presentation.slides;
    slides.load('items/index,items/id');
    await context.sync();
    const totalBefore = slides.items.length;
    let insertAfterIndex = totalBefore - 1;

    try {
      const selected = presentation.getSelectedSlides();
      selected.load('items/index');
      await context.sync();
      if (selected.items.length > 0) insertAfterIndex = selected.items[0].index;
    } catch {
      // 某些视图没有“选中幻灯片”，此时在末尾追加。
    }

    let blankLayout: { id: string; slideMasterId: string } | undefined;
    try {
      const master = presentation.slideMasters.getItemAt(0);
      master.load('id');
      const layouts = master.layouts;
      layouts.load('items/id,items/type');
      await context.sync();
      const blank = layouts.items.find((layout) => String(layout.type) === 'Blank');
      if (blank && master.id) blankLayout = { id: blank.id, slideMasterId: master.id };
    } catch {
      // 找不到空白版式时使用宿主默认版式。
    }

    // slides.add 返回 void；先批量添加，再重新读取集合拿到新幻灯片的代理对象。
    const existingCount = slides.items.length;
    for (let index = 0; index < deck.slides.length; index += 1) {
      slides.add(blankLayout);
    }
    await context.sync();
    slides.load('items/index,items/id');
    await context.sync();

    const newSlides = slides.items.slice(existingCount);
    for (let index = 0; index < newSlides.length; index += 1) {
      const spec = deck.slides[index];
      const slide = newSlides[index];
      if (!spec) break;

      const backgroundShape = slide.shapes.addGeometricShape(PowerPoint.GeometricShapeType.rectangle, {
        left: 0,
        top: 0,
        width: 960,
        height: 540,
      });
      backgroundShape.fill.setSolidColor('#F7F3EA');
      backgroundShape.lineFormat.visible = false;
      const accent = slide.shapes.addGeometricShape(PowerPoint.GeometricShapeType.rectangle, {
        left: 0,
        top: 0,
        width: 960,
        height: 10,
      });
      accent.fill.setSolidColor('#C99B4E');
      accent.lineFormat.visible = false;

      const titleBox = slide.shapes.addTextBox(spec.title, {
        left: 64,
        top: 68,
        width: 832,
        height: 112,
      });
      titleBox.textFrame.wordWrap = true;
      titleBox.textFrame.textRange.font.size = 32;
      titleBox.textFrame.textRange.font.bold = true;
      titleBox.textFrame.textRange.font.color = '#143D34';

      if (spec.body) {
        const bodyBox = slide.shapes.addTextBox(spec.body, {
          left: 72,
          top: 204,
          width: 820,
          height: 300,
        });
        bodyBox.textFrame.wordWrap = true;
        bodyBox.textFrame.textRange.font.size = 20;
        bodyBox.textFrame.textRange.font.color = '#26352F';
      }

      slide.moveTo(insertAfterIndex + 1 + index);
    }

    await context.sync();
  });

  return {
    message: deck.truncated
      ? `已新增 ${deck.slides.length} 页幻灯片（内容较长，仅生成前 ${deck.slides.length} 页）`
      : `已新增 ${deck.slides.length} 页幻灯片`,
  };
}

export function toUserFacingOfficeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/AccessDenied|access denied|permission denied|not permitted/i.test(message)) {
    return 'Office 拒绝了操作。请确认文档已启用编辑，并且没有受保护视图或只读限制。';
  }
  if (/isSetSupported|not supported|not implemented|GeneralException|RichApi/i.test(message)) {
    return '当前 Office 版本或文档状态不支持此操作，请更新 Office 后重试。';
  }
  return message || 'Office 操作失败，请重试。';
}

function createDemoRuntime(host: Host): HostRuntime {
  let contextLimit = DEFAULT_CONTEXT_LIMIT;
  let autoOpen = false;
  return {
    host,
    isDemo: true,
    setContextLimit(limit) {
      contextLimit = limit;
    },
    async getContext() {
      const raw = DEMO_TEXT[host];
      const clamped = clampContext(raw, contextLimit);
      if (host === 'word') {
        return baseContext('word', {
          kind: 'selection',
          title: '当前选区',
          detail: describeLimit(`所选文字 · ${countChars(raw).toLocaleString()} 字 · 演示数据`, clamped.truncated),
          fileName: DEMO_FILES.word,
          text: clamped.text,
          hasSelection: true,
        });
      }
      if (host === 'excel') {
        return baseContext('excel', {
          kind: 'selection',
          title: '所选区域',
          detail: describeLimit('A1:D7 · 7 行 × 4 列 · 演示数据', clamped.truncated),
          fileName: DEMO_FILES.excel,
          text: clamped.text,
        });
      }
      return baseContext('powerpoint', {
        kind: 'slide',
        title: '当前幻灯片',
        detail: describeLimit('第 3 页 · 4 个文本形状 · 演示数据', clamped.truncated),
        fileName: DEMO_FILES.powerpoint,
        text: clamped.text,
      });
    },
    async apply(_text, action) {
      switch (action) {
        case 'word-insert':
          return { message: '演示模式：已模拟插入到文档（浏览器预览不会修改本地文件）' };
        case 'word-replace':
          return { message: '演示模式：已模拟替换选区（浏览器预览不会修改本地文件）' };
        case 'excel-new-sheet':
          return { message: '演示模式：已模拟在新工作表中写入表格（浏览器预览不会修改本地文件）' };
        case 'excel-write-selection':
          return { message: '演示模式：已模拟写入所选区域（浏览器预览不会修改本地文件）' };
        case 'ppt-new-slides':
          return { message: '演示模式：已模拟生成幻灯片（浏览器预览不会修改本地文件）' };
        default:
          throw new Error('不支持的操作。');
      }
    },
    async getAutoOpen() {
      return autoOpen;
    },
    async setAutoOpen(enabled) {
      autoOpen = enabled;
    },
    async locate(candidates) {
      const target = candidates.find((candidate) => candidate.trim());
      if (!target) return { found: false, message: '没有可定位的原文片段。' };
      const hostLabel =
        host === 'word' ? ' Word 文档' : host === 'excel' ? ' Excel 工作表' : ' PowerPoint 演示文稿';
      return {
        found: true,
        message: `演示模式：已模拟在${hostLabel}中定位到「${shortenLocateLabel(target)}」（浏览器预览不会移动真实光标）`,
      };
    },
  };
}

function createOfficeRuntime(host: Host): HostRuntime {
  let contextLimit = DEFAULT_CONTEXT_LIMIT;
  const readContext = async (): Promise<DocContext> => {
    if (host === 'word') return readWordContext(contextLimit);
    if (host === 'excel') return readExcelContext(contextLimit);
    return readPowerPointContext(contextLimit);
  };

  const apply = async (text: string, action: OfficeAction): Promise<OfficeActionResult> => {
    if (host === 'word') return applyWord(text, action);
    if (host === 'excel') return applyExcel(text, action);
    return applyPowerPoint(text, action);
  };

  return {
    host,
    isDemo: false,
    setContextLimit(limit) {
      if (Number.isFinite(limit) && limit > 0) contextLimit = limit;
    },
    async getContext() {
      try {
        return await readContext();
      } catch (error) {
        return baseContext(host, {
          kind: 'none',
          title: '无法读取当前内容',
          detail: toUserFacingOfficeError(error),
          fileName: getFileName(host),
          text: '',
          error: toUserFacingOfficeError(error),
        });
      }
    },
    apply,
    async getAutoOpen() {
      try {
        const settings = typeof Office !== 'undefined' ? Office.context?.document?.settings : undefined;
        return settings ? readAutoOpenSetting(settings as unknown as AutoOpenSettingsLike) : false;
      } catch {
        return false;
      }
    },
    async setAutoOpen(enabled) {
      const settings = typeof Office !== 'undefined' ? Office.context?.document?.settings : undefined;
      if (!settings) {
        throw new Error('当前环境无法保存该文档的自动打开设置。');
      }
      try {
        await saveAutoOpenSetting(settings as unknown as AutoOpenSettingsLike, enabled);
      } catch (error) {
        throw new Error(toUserFacingOfficeError(error));
      }
    },
    async locate(candidates) {
      if (host === 'word') return locateInWord(candidates);
      if (host === 'excel') return locateInExcel(candidates);
      return locateInPowerPoint(candidates);
    },
  };
}

function resolveOfficeHost(): Promise<Host | null> {
  if (typeof Office === 'undefined' || typeof Office.onReady !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: Host | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => {
      // 部分 Office 客户端在 onReady 回调前就已暴露 host；再做一次观察，
      // 避免慢速首屏被误判成普通浏览器。
      finish(normalizeHostName(Office.context?.host));
    }, 4_000);
    try {
      Office.onReady((info) => finish(normalizeHostName(info?.host)))
        .then((info) => finish(normalizeHostName(info?.host)))
        .catch(() => finish(null));
    } catch {
      finish(null);
    }
  });
}

/**
 * 在 Office 中等待 Office.onReady 并读取宿主类型；普通浏览器或 ?demo=1
 * 会进入演示适配器，方便不依赖 Office 验证完整界面与流式交互。
 */
export async function createHostRuntime(): Promise<HostRuntime> {
  const params = new URLSearchParams(window.location.search);
  const forcedDemo = params.get('demo') === '1';
  if (!forcedDemo) {
    const officeHost = await resolveOfficeHost();
    if (officeHost) return createOfficeRuntime(officeHost);
  }
  const requestedHost = normalizeHostName(params.get('host')) || 'word';
  return createDemoRuntime(requestedHost);
}
