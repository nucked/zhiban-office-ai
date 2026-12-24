/**
 * 选择要发送给模型的 Excel 单元格文本。
 *
 * Excel 的 Range.values 返回底层值（例如日期 2026/7/27 会变成序列号 46230），
 * Range.text 返回用户在单元格中看到的格式化显示文本。分析应基于显示文本，
 * 否则模型可能误以为日期列显示成了数字，从而给出错误的格式建议。
 * 仅当显示文本为空或被列宽截断为 #### 时，才回退到原始值。
 */
export function mergeExcelDisplayMatrix(values: unknown[][], texts: unknown[][]): unknown[][] {
  return values.map((row, rowIndex) =>
    row.map((value, columnIndex) => {
      const rawText = texts?.[rowIndex]?.[columnIndex];
      const display = rawText === null || rawText === undefined ? '' : String(rawText).trim();
      if (display && !/^#{2,}$/.test(display)) return display;
      return value ?? '';
    }),
  );
}
