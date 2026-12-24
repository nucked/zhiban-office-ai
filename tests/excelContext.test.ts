import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mergeExcelDisplayMatrix } from '../src/lib/excelContext.ts';
import { matrixToContext } from '../src/lib/markdown.ts';

describe('Excel 上下文读取显示文本', () => {
  it('日期、货币等使用单元格显示文本，不把日期序列号发给模型', () => {
    const values = [
      ['转账支出', '', ''],
      [46230, 171, '液压撑杆'],
      [46244, 52.5, '减震块螺丝 扳手'],
    ];
    const texts = [
      ['转账支出', '', ''],
      ['2026/7/27', '¥ 171.00', '液压撑杆'],
      ['2026/8/10', '¥ 52.50', '减震块螺丝 扳手'],
    ];
    const merged = mergeExcelDisplayMatrix(values, texts);
    assert.deepEqual(merged, [
      ['转账支出', '', ''],
      ['2026/7/27', '¥ 171.00', '液压撑杆'],
      ['2026/8/10', '¥ 52.50', '减震块螺丝 扳手'],
    ]);
    const context = matrixToContext(merged, 60, 12);
    assert.match(context, /2026\/7\/27\t¥ 171\.00\t液压撑杆/);
    assert.equal(context.includes('46230'), false);
  });

  it('显示文本为空或被列宽截断为 #### 时回退到原始值', () => {
    const values = [[123, 456789, 0, null]];
    const texts = [['', '####', '0', '']];
    assert.deepEqual(mergeExcelDisplayMatrix(values, texts), [[123, 456789, '0', '']]);
    assert.deepEqual(mergeExcelDisplayMatrix([[46230]], [[undefined as unknown as string]]), [[46230]]);
  });
});
