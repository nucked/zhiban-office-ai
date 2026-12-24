import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  clipText,
  isTableSeparator,
  markdownToPlainText,
  matrixToContext,
  parseMatrixFromMarkdown,
  parseSlideDeck,
  splitTableRow,
  stripInlineMarkdown,
} from '../src/lib/markdown.ts';

describe('Markdown 转换', () => {
  it('解析标准 Markdown 表格，保留转义竖线并补齐列', () => {
    const result = parseMatrixFromMarkdown(
      [
        '前言',
        '',
        '| 产品 | 收入 | 说明 |',
        '| --- | ---: | :---: |',
        '| 星河 CRM | 1280 | 含 **续费** |',
        '| A \\| B | 20 | `自动` |',
        '| 第三行 | 5 |',
      ].join('\n'),
    );
    assert.equal(result.source, 'table');
    assert.equal(result.truncated, false);
    assert.deepEqual(result.matrix, [
      ['产品', '收入', '说明'],
      ['星河 CRM', '1280', '含 续费'],
      ['A | B', '20', '自动'],
      ['第三行', '5', ''],
    ]);
  });

  it('没有表格时把纯文本按行写入一列，并保留 Tab 分列', () => {
    const result = parseMatrixFromMarkdown(
      ['### 建议', '- 第一项', '', '1. 第二项', 'A\tB\tC', '**结论**'].join('\n'),
    );
    assert.equal(result.source, 'text');
    assert.deepEqual(result.matrix, [
      ['建议', '', ''],
      ['• 第一项', '', ''],
      ['1. 第二项', '', ''],
      ['A', 'B', 'C'],
      ['结论', '', ''],
    ]);
  });

  it('跳过代码围栏标记并拒绝空内容', () => {
    const result = parseMatrixFromMarkdown('```\n=SUM(A1:A3)\n```');
    assert.deepEqual(result.matrix, [['=SUM(A1:A3)']]);
    assert.throws(() => parseMatrixFromMarkdown('   \n\n---'), /没有可写入/);
  });

  it('正确识别分隔行拆分转义竖线', () => {
    assert.equal(isTableSeparator('| --- | :---: | ---: |'), true);
    assert.equal(isTableSeparator('| --- | 内容 |'), false);
    assert.deepEqual(splitTableRow('| a \\| b | c |'), ['a | b', 'c']);
  });

  it('将 Markdown 转成适合 Word 的纯文本', () => {
    const plain = markdownToPlainText(
      [
        '# 标题',
        '',
        '- **加粗**与 `代码`',
        '',
        '| A | B |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '> 引用',
      ].join('\n'),
    );
    assert.match(plain, /^标题/);
    assert.match(plain, /• 加粗与 代码/);
    assert.match(plain, /A\tB/);
    assert.match(plain, /引用/);
    assert.doesNotMatch(plain, /^#|\*\*|```/m);
  });

  it('提取链接文本并保留地址，去除强调标记', () => {
    assert.equal(
      stripInlineMarkdown('查看 [文档](https://example.com)，**现在**就去 *试试* 吧。'),
      '查看 文档（https://example.com），现在就去 试试 吧。',
    );
  });

  it('把二维数组转换并清理 TSV 上下文', () => {
    const text = matrixToContext(
      [
        ['产品', '收入'],
        ['星河 CRM', 1280],
        ['', null],
        ['多行\n文本', 'x  y'],
      ],
      10,
      10,
    );
    assert.equal(text, '产品\t收入\n星河 CRM\t1280\n多行 文本\tx y');
  });

  it('裁剪长文本到指定字符数以内', () => {
    const clipped = clipText('一二三四五六七八九十', 6);
    assert.equal([...clipped].length, 6);
    assert.match(clipped, /…$/);
  });
});

describe('幻灯片拆分', () => {
  it('按 ## 标题拆页并规范列表', () => {
    const deck = parseSlideDeck(
      [
        '以下是演示大纲：',
        '',
        '## 市场机会',
        '- 需求正在增长',
        '- **效率**是核心痛点',
        '',
        '### 关键数据',
        '1. 增长 18%',
        '',
        '## 下一步',
        '- 发布行业方案',
      ].join('\n'),
    );
    assert.equal(deck.truncated, false);
    assert.deepEqual(
      deck.slides.map((slide) => slide.title),
      ['概览', '市场机会', '下一步'],
    );
    assert.equal(deck.slides[0].body, '以下是演示大纲：');
    assert.match(deck.slides[1].body, /• 需求正在增长/);
    assert.match(deck.slides[1].body, /• 效率是核心痛点/);
    assert.match(deck.slides[1].body, /• 关键数据/);
    assert.match(deck.slides[1].body, /1\. 增长 18%/);
  });

  it('没有标题时按 --- 分页，第一行作为标题', () => {
    const deck = parseSlideDeck('第一页标题\n- 要点 A\n\n---\n\n第二页标题\n- 要点 B');
    assert.deepEqual(deck.slides, [
      { title: '第一页标题', body: '• 要点 A' },
      { title: '第二页标题', body: '• 要点 B' },
    ]);
  });

  it('把表格行转为可读要点，并忽略多余分隔行', () => {
    const deck = parseSlideDeck(
      '## 数据\n| 区域 | 收入 |\n| --- | --- |\n| 华东 | 1280 |\n\n---\n\n## 结论\n- 保持增长',
    );
    assert.equal(deck.slides.length, 2);
    assert.match(deck.slides[0].body, /• 区域 · 收入/);
    assert.match(deck.slides[0].body, /• 华东 · 1280/);
  });

  it('限制最多 12 页并标记截断', () => {
    const input = Array.from({ length: 15 }, (_, index) => `## 第 ${index + 1} 页\n- 内容`).join('\n');
    const deck = parseSlideDeck(input);
    assert.equal(deck.slides.length, 12);
    assert.equal(deck.truncated, true);
    assert.equal(deck.slides[11].title, '第 12 页');
  });

  it('兼容模型把整个回答包在 Markdown 代码围栏中的情况', () => {
    const deck = parseSlideDeck('```markdown\n## 第一页\n- 要点\n```');
    assert.equal(deck.slides.length, 1);
    assert.equal(deck.slides[0].title, '第一页');
    assert.throws(() => parseSlideDeck('  \n\n'), /没有可生成幻灯片/);
  });
});
