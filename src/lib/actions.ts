import type { Host, QuickAction } from '../types';

export const HOST_LABEL: Record<Host, string> = {
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
};

export const HOST_DEFAULT_FILE: Record<Host, string> = {
  word: '未命名文档.docx',
  excel: '未命名工作簿.xlsx',
  powerpoint: '未命名演示文稿.pptx',
};

export const QUICK_ACTIONS: Record<Host, QuickAction[]> = {
  word: [
    {
      id: 'summarize',
      label: '总结要点',
      hint: '提炼结论与重点',
      prompt: '请总结以下内容的要点，用简洁的分点列出，不要遗漏关键结论。',
      icon: 'spark',
    },
    {
      id: 'polish',
      label: '润色文字',
      hint: '更清晰、更专业',
      prompt:
        '请润色以下内容：保持原意和原有语言，改善表达、逻辑与语气，使其更专业、清晰、自然。直接给出润色后的版本，不要添加说明。',
      icon: 'pen',
    },
    {
      id: 'expand',
      label: '扩写内容',
      hint: '补充论据与细节',
      prompt:
        '请在不改变核心观点和事实的前提下扩写以下内容，补充必要的论据、细节和过渡，使表达更完整。直接给出扩写后的版本。',
      icon: 'expand',
    },
    {
      id: 'translate',
      label: '翻译成英文',
      hint: '自然、专业的译文',
      prompt: '请将以下内容翻译成自然、专业的英文，保留原有结构与语气，只输出译文。',
      icon: 'translate',
    },
  ],
  excel: [
    {
      id: 'analyze',
      label: '分析数据',
      hint: '洞察趋势与异常',
      prompt:
        '请分析当前表格数据：概括主要趋势与异常，指出值得关注的发现，并给出可执行的建议。使用简洁的分点，结论要基于数据。',
      icon: 'chart',
    },
    {
      id: 'formula',
      label: '编写公式',
      hint: '即用公式与解释',
      prompt:
        '请根据当前表格结构和我的需求，编写 Excel 公式。先给出可直接粘贴的公式（放在代码块中），再用一两句话解释参数、区域与注意事项。',
      icon: 'sigma',
    },
    {
      id: 'clean',
      label: '规范数据',
      hint: '识别并整理脏数据',
      prompt:
        '请检查当前表格数据的质量问题（缺失、重复、格式不一致等），用标准 Markdown 表格给出建议处理后的结果，并简要说明处理规则。',
      icon: 'table',
    },
    {
      id: 'chart',
      label: '推荐图表',
      hint: '选对图表讲数据',
      prompt:
        '请根据当前数据推荐最合适的 2–3 种图表，分别说明适合展示的字段、选择理由，以及应该避免的图表误区。',
      icon: 'slides',
    },
  ],
  powerpoint: [
    {
      id: 'outline',
      label: '生成大纲',
      hint: '一页一个核心观点',
      prompt:
        '请根据以下内容生成一份逻辑清晰的演示文稿大纲。每页使用「## 标题」开头，下面用 3–6 条以「- 」开头的要点概括；不要添加开场白或结尾说明。',
      icon: 'list',
    },
    {
      id: 'expand-slides',
      label: '扩成幻灯片',
      hint: '素材变成演示文案',
      prompt:
        '请把以下内容扩展为 5–8 页的演示文稿文案。每页使用「## 标题」开头，下面用 3–6 条以「- 」开头的要点表述；不要添加开场白或结尾说明。',
      icon: 'slides',
    },
    {
      id: 'shorten',
      label: '精简文字',
      hint: '更短、更适合演示',
      prompt:
        '请将以下内容精简为更适合幻灯片展示的短句，保留关键信息与数字，去掉重复和修饰性表达。每页使用「## 标题」开头，下面用要点列出。',
      icon: 'scissors',
    },
    {
      id: 'speaker-notes',
      label: '演讲备注',
      hint: '把要点讲成好故事',
      prompt:
        '请为以下幻灯片内容撰写一段自然、有感染力的演讲备注。开头能抓住注意力，中段讲清重点，结尾给出明确的收束。字数控制在 300 字左右。',
      icon: 'mic',
    },
  ],
};
