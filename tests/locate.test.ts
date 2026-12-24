import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildLocateSearchTerms,
  buildWordSearchQueries,
  extractLocateCandidates,
  extractLocatePlan,
  filterGroundedCandidates,
  hastToPlainText,
  isProofreadingRequest,
  normalizeForLocate,
  shortenLocateLabel,
} from '../src/lib/locate.ts';

describe('Word 校对结果定位解析', () => {
  it('从 hast 列表项节点提取纯文本', () => {
    const node = {
      type: 'element',
      tagName: 'li',
      children: [
        { type: 'text', value: '第五条：' },
        { type: 'element', tagName: 'strong', children: [{ type: 'text', value: '本合价款' }] },
        { type: 'element', tagName: 'br' },
        { type: 'text', value: '应为“本合同价款”' },
      ],
    };
    assert.equal(hastToPlainText(node), '第五条：本合价款\n应为“本合同价款”');
    assert.equal(hastToPlainText(null), '');
  });

  it('截图中的校对条目：只把修改前的原文引句作为定位目标', () => {
    const text =
      '1. 第五条 1.1（3）：“履约保证金为本合价款总额的5%” → 应为“本合同价款总额”（漏“同”字）。同款（4）及 2.1（3）同样漏字。';
    const plan = extractLocatePlan(text);
    assert.equal(plan.kind, 'quote');
    assert.deepEqual(plan.candidates, ['履约保证金为本合价款总额的5%']);
    // 不再把“第五条”混进引文候选，避免引文匹配失败时悄悄跳到条款标题。
    assert.equal(plan.candidates.some((item) => item.startsWith('第五条')), false);
    assert.equal(plan.candidates.some((item) => item.includes('本合同价款总额')), false);
  });

  it('带多个原文引号的条目会保留引文顺序', () => {
    const text =
      '第五条 1.2：“甲方收到业主退还履约保函或履约保证金后”—本合同1.1选“无履约保证金”，此条与选择矛盾，建议核对是否保留。';
    const candidates = extractLocateCandidates(text);
    assert.equal(candidates[0], '甲方收到业主退还履约保函或履约保证金后');
    assert.ok(candidates.includes('无履约保证金'));
  });

  it('引文内部出现“应为”等词时不会被误当成分隔点', () => {
    const text = '第一条：“本合同价款应为含税价” → 建议确认税率与开票类型。';
    const candidates = extractLocateCandidates(text);
    assert.equal(candidates[0], '本合同价款应为含税价');
    assert.equal(candidates.some((item) => item.includes('建议确认')), false);
  });

  it('只有“建议改为……”中的替换文本时不把它当作原文定位', () => {
    assert.deepEqual(extractLocateCandidates('应统一为“本合同价款总额”。'), []);
    assert.deepEqual(extractLocateCandidates('第五条：建议改为“本合同价款总额”。'), [
      '第五条',
    ]);
  });

  it('含省略号的引文会拆出可搜索的片段', () => {
    const candidates = extractLocateCandidates(
      '第六条：“甲方应……承担全部违约责任” → 建议补全中间省略的内容。',
    );
    assert.equal(candidates[0], '承担全部违约责任');
    assert.ok(candidates.includes('甲方应……承担全部违约责任'));
  });

  it('模型把“加盖”误识别成重复时，错误引文不会通过原文核对', () => {
    const plan = extractLocatePlan(
      '第五条 1（1）：“必须加盖加盖乙方公司公章方为有效”—“加盖”重复，应删去一个。',
    );
    assert.equal(plan.kind, 'quote');
    assert.deepEqual(plan.candidates, ['必须加盖加盖乙方公司公章方为有效']);

    const realDocument =
      '涉及结算数量和金额的确认事宜，必须加盖乙方公司公章方为有效，执行本合同约定的工作；';
    assert.deepEqual(filterGroundedCandidates(plan.candidates, realDocument), []);
    // 原文只有一个“加盖”；正确引用可以通过核对。
    assert.deepEqual(
      filterGroundedCandidates(['必须加盖乙方公司公章方为有效'], realDocument),
      ['必须加盖乙方公司公章方为有效'],
    );
  });

  it('原文核对忽略空格、标点与全半角差异', () => {
    assert.equal(normalizeForLocate('本合价款总额的 5%'), '本合价款总额的5');
    assert.deepEqual(
      filterGroundedCandidates(
        ['履约保证金为本合价款总额的 5%'],
        '（3）履约保证金为本合价款总额的5%,签订合同前先缴纳 / 元',
      ),
      ['履约保证金为本合价款总额的 5%'],
    );
  });

  it('跨表格单元格的引文会退回到有辨识度的片段进行 Word 搜索', () => {
    const queries = buildWordSearchQueries(['传真/固话 0998--2592896']);
    assert.equal(queries[0], '传真/固话 0998--2592896');
    assert.equal(queries[1], '0998--2592896');
    // 不再尝试把两个表格单元格拼成一整句。
    assert.equal(queries.includes('传真/固话'), false);
    const spacedQueries = buildWordSearchQueries(['传真/固话 09982592896']);
    assert.equal(spacedQueries[1], '09982592896');
    const colonQueries = buildWordSearchQueries(['传真/固话：0998—2592896']);
    assert.ok(colonQueries.includes('0998—2592896'));
    assert.ok(colonQueries.includes('09982592896'));
  });

  it('跨分句的长引文会尝试句号/分号分隔的片段', () => {
    const queries = buildWordSearchQueries([
      '退场结算：设备退场时支付至结算金额的90%；最终结清：退场三个月后支付至结算金额的100%',
    ]);
    assert.equal(queries[0], '退场结算：设备退场时支付至结算金额的90%；最终结清：退场三个月后支付至结算金额的100%');
    assert.ok(queries.some((query) => query.startsWith('退场结算')));
    assert.ok(queries.some((query) => query.startsWith('最终结清')));
  });

  it('幻觉引文不会拆出无关的搜索片段，引文两端符号会自动清理', () => {
    assert.deepEqual(buildWordSearchQueries(['必须加盖加盖乙方公司公章方为有效']), [
      '必须加盖加盖乙方公司公章方为有效',
    ]);
    const headingQueries = buildWordSearchQueries(['§十二、事故处理']);
    assert.equal(headingQueries[0], '§十二、事故处理');
    assert.equal(headingQueries[1], '十二、事故处理');
  });

  it('为 Excel / PowerPoint 生成去重且归一化的定位搜索词', () => {
    const terms = buildLocateSearchTerms(['传真/固话：0998—2592896']);
    assert.equal(terms[0].term, '传真/固话：0998—2592896');
    assert.ok(terms.some((item) => item.normalized === '09982592896'));
    assert.equal(new Set(terms.map((item) => item.normalized)).size, terms.length);
    assert.ok(terms.every((item) => item.normalized.length >= 2));
  });

  it('没有引文的校对建议会退回到“第 X 条”定位', () => {
    assert.deepEqual(extractLocateCandidates('第六条 2（1）：应补充验收标准与整改期限。'), [
      '第六条 2',
      '第六条',
    ]);
  });

  it('普通总结列表不会出现定位按钮', () => {
    assert.deepEqual(extractLocateCandidates('主题明确：围绕核心议题展开，没有明显偏题。'), []);
    assert.deepEqual(extractLocateCandidates('建议补充行动项，明确负责人和时间节点。'), []);
  });

  it('正确识别校对请求，普通分析/总结请求不会被当作校对', () => {
    assert.equal(isProofreadingRequest('查找错别字'), true);
    assert.equal(isProofreadingRequest('帮我校对一下这份合同'), true);
    assert.equal(isProofreadingRequest('检查标点错误'), true);
    assert.equal(isProofreadingRequest('分析数据'), false);
    assert.equal(isProofreadingRequest('请总结这份表格的收支情况'), false);
  });

  it('Excel 分析里的“短日期”引用不在表格上下文中，且分析请求不显示原文未找到', () => {
    const answerItem =
      '5. 日期列显示为数字（如 46230），实际值为 2026-07-27，把该列设为“短日期”格式即可正常显示。';
    const plan = extractLocatePlan(answerItem);
    assert.equal(plan.kind, 'quote');
    assert.deepEqual(plan.candidates, ['短日期']);
    assert.deepEqual(
      filterGroundedCandidates(plan.candidates, '日期\t金额\t摘要\t备注\n2026/7/27\t171\t\t液压撑杆'),
      [],
    );
    // 用户只要求“分析”，这类未命中的引号不应被标成“原文未找到”。
    assert.equal(isProofreadingRequest('分析'), false);
  });

  it('没有引用的普通条目里出现引文时仍可定位', () => {
    assert.deepEqual(
      extractLocateCandidates('核心表述“平均上线周期从 28 天缩短至 19 天”值得在汇报中强调。'),
      ['平均上线周期从 28 天缩短至 19 天'],
    );
  });

  it('定位提示中的引文会截断到合适长度', () => {
    assert.equal(shortenLocateLabel('一二三四五六七八九十', 6), '一二三四五六…');
    assert.equal(shortenLocateLabel(' 短文本 ', 6), '短文本');
  });
});
