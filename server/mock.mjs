const clip = (value, max = 64) => {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
};

const PROOFREADING_INTENT = /错别字|校对|纠错|查错|查找错/;

function mockWordProofread(prompt, contextText) {
  return [
    '> 当前为**演示模式**，以下校对条目用于演示「点击定位」功能，并非真实大模型的校对结果。',
    '',
    '### 校对结果（示例）',
    '',
    `已收到问题「${clip(prompt, 40)}」，并读取约 ${contextText.length.toLocaleString()} 个字符的文档上下文。`,
    '',
    '1. **第一处（示例）**：“企业服务业务贡献了 62% 的新增收入” → 建议核对统计口径。',
    '2. **第二处（示例）**：“平均上线周期从 28 天缩短至 19 天” → 建议补充对比基期。',
    '3. **第三处（示例）**：“客户满意度提升至 4.7 / 5” → 建议统一评分格式。',
    '',
    '点击任意条目末尾的「定位」按钮，可在 Word 文档中选中对应原文并滚动到该位置。',
  ].join('\n');
}

function mockWord(prompt, contextText) {
  if (PROOFREADING_INTENT.test(prompt)) {
    return mockWordProofread(prompt, contextText);
  }
  return [
    '> 当前为**演示模式**，以下内容由本地示例生成，尚未调用真实大模型。',
    '',
    '### 一句话结论',
    '',
    '这份材料已经具备清晰的主题，下一步是把核心观点前置，并补充可验证的数据与行动项。',
    '',
    '### 建议保留的要点',
    '',
    '- **主题明确**：围绕当前文档的核心议题展开，没有明显偏题。',
    `- **上下文已带入**：本次发送携带约 ${contextText.length.toLocaleString()} 个字符，用户的问题是「${clip(prompt, 46)}」。`,
    '- **可以更具体**：把结论、依据和下一步行动分开写，读者会更容易抓住重点。',
    '- **补充行动项**：为每个结论写清负责人、时间节点与验收标准。',
    '',
    '配置 `.env` 中的 `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`，并把 `MOCK_LLM` 设为 `0` 后，即可获得真实模型回答。',
  ].join('\n');
}

function mockExcelProofread(prompt, contextText) {
  return [
    '> 当前为**演示模式**，以下校对条目用于演示 Excel 的「点击定位」功能，并非真实校对结果。',
    '',
    '### 校对结果（示例）',
    '',
    `已收到问题「${clip(prompt, 40)}」，并读取约 ${contextText.length.toLocaleString()} 个字符的表格上下文。`,
    '',
    '1. **A2 单元格附近**：“星河 CRM” → 建议核对产品正式名称与命名规范。',
    '2. **A4 单元格附近**：“云帆分析” → 建议与业务方确认产品线名称。',
    '',
    '点击任意条目末尾的「定位」按钮，可模拟切换到对应工作表并选中单元格。',
  ].join('\n');
}

function mockExcel(prompt, contextText) {
  if (PROOFREADING_INTENT.test(prompt)) return mockExcelProofread(prompt, contextText);
  return [
    '> 当前为**演示模式**，以下表格用于展示「把模型结果写入 Excel」的完整流程，并非对真实数据的分析结论。',
    '',
    '### 示例分析',
    '',
    `已收到问题「${clip(prompt, 46)}」，并读取约 ${contextText.length.toLocaleString()} 个字符的表格上下文。`,
    '',
    '| 维度 | 示例观察 | 建议动作 |',
    '| --- | --- | --- |',
    '| 增长表现 | 不同产品之间差异明显 | 对高增长产品追加投入并复盘原因 |',
    '| 区域结构 | 区域集中度较高 | 评估单一区域波动带来的风险 |',
    '| 数据质量 | 关注缺失值与口径一致性 | 固定字段口径并记录异常值 |',
    '',
    '将鼠标悬停或点击下方按钮，可把这张表现例表写入新工作表，体验端到端流程。',
  ].join('\n');
}

function mockPowerPointProofread(prompt, contextText) {
  return [
    '> 当前为**演示模式**，以下校对条目用于演示 PowerPoint 的「点击定位」功能，并非真实校对结果。',
    '',
    '### 校对结果（示例）',
    '',
    `已收到问题「${clip(prompt, 40)}」，并读取约 ${contextText.length.toLocaleString()} 个字符的幻灯片上下文。`,
    '',
    '1. **第 3 页标题**：“让每一份文档都会思考” → 建议确认标题措辞是否与发布会主题一致。',
    '2. **第 3 页正文**：“从选中文字到插入成稿，只需要一次对话” → 建议核对标点与句子节奏。',
    '',
    '点击任意条目末尾的「定位」按钮，可模拟跳转到对应幻灯片并选中文本框。',
  ].join('\n');
}

function mockPowerPoint(prompt, contextText) {
  if (PROOFREADING_INTENT.test(prompt)) return mockPowerPointProofread(prompt, contextText);
  return [
    '## 演示模式说明',
    '',
    '- 这是由本地示例生成的回答，尚未调用真实大模型。',
    `- 已带入约 ${contextText.length.toLocaleString()} 个字符的幻灯片上下文。`,
    `- 收到的问题：${clip(prompt, 42)}`,
    '',
    '## 当前幻灯片的核心信息',
    '',
    '- 先说明要解决的问题，再给出方案与证据。',
    '- 每页只保留一个中心观点，用短句表达。',
    '- 使用数字和对比让结论更有说服力。',
    '',
    '## 下一步',
    '',
    '- 在 `.env` 配置真实的 OpenAI 兼容模型服务。',
    '- 关闭 `MOCK_LLM` 后重新启动。',
    '- 点击「生成幻灯片」即可把回答排成新页面。',
  ].join('\n');
}

export function buildMockReply({ host, messages, context, images = [] }) {
  const prompt = messages.at(-1)?.content || '';
  const contextText = context?.text || '';
  let reply;
  if (host === 'excel') reply = mockExcel(prompt, contextText);
  else if (host === 'powerpoint') reply = mockPowerPoint(prompt, contextText);
  else reply = mockWord(prompt, contextText);
  if (images.length > 0) {
    return [
      `> 已收到 ${images.length} 张图片；当前为演示模式，不会真正调用视觉模型识别图片内容。`,
      '',
      reply,
    ].join('\n');
  }
  return reply;
}
