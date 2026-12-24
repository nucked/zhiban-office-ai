// 功能区按钮使用 ShowTaskpane 动作，不需要 ExecuteFunction。
// commands.html 仍按 manifest 的 FunctionFile 约定加载 Office.js 并完成初始化。
if (typeof Office !== 'undefined' && typeof Office.onReady === 'function') {
  Office.onReady(() => undefined).catch(() => undefined);
}

export {};
