import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';

import { ensureCertificates, PROJECT_ROOT } from '../scripts/certs.mjs';

const MAIN_PORT = 3199;
const ERROR_PORT = 3200;
const GATEWAY_PORT = 3201;
const UPSTREAM_PORT = 3399;
const SCREENSHOT_DIR = resolve(PROJECT_ROOT, 'docs', 'screenshots');
const BASE_MAIN = `https://localhost:${MAIN_PORT}`;
const BASE_ERROR = `https://localhost:${ERROR_PORT}`;
const BASE_GATEWAY = `https://localhost:${GATEWAY_PORT}`;

function findChromium() {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH;
  const direct = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const candidate of direct) if (existsSync(candidate)) return candidate;

  const cacheDirs = [
    join(homedir(), 'Library', 'Caches', 'ms-playwright'),
    join(homedir(), '.cache', 'ms-playwright'),
    join(homedir(), 'AppData', 'Local', 'ms-playwright'),
  ];
  for (const cacheDir of cacheDirs) {
    if (!existsSync(cacheDir)) continue;
    for (const entry of readdirSync(cacheDir)) {
      if (!entry.startsWith('chromium-')) continue;
      const candidates = [
        join(cacheDir, entry, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        join(cacheDir, entry, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
        join(cacheDir, entry, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
        join(cacheDir, entry, 'chrome-linux', 'chrome'),
        join(cacheDir, entry, 'chrome-win', 'chrome.exe'),
      ];
      for (const candidate of candidates) if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function waitForServer(port, child, timeoutMs = 12_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    let output = '';
    if (child.stdout) child.stdout.on('data', (chunk) => (output += chunk.toString()));
    if (child.stderr) child.stderr.on('data', (chunk) => (output += chunk.toString()));
    child.once('exit', (code) => {
      if (!settled) {
        settled = true;
        reject(new Error(`测试服务提前退出（${code}）：\n${output}`));
      }
    });

    const attempt = () => {
      if (settled) return;
      const req = httpsRequest(
        { host: '127.0.0.1', port, path: '/api/health', method: 'GET', rejectUnauthorized: false, timeout: 1000 },
        (res) => {
          res.resume();
          if (res.statusCode === 200 && !settled) {
            settled = true;
            resolvePromise();
            return;
          }
          setTimeout(attempt, 120);
        },
      );
      req.on('error', () => setTimeout(attempt, 120));
      req.on('timeout', () => {
        req.destroy();
        setTimeout(attempt, 120);
      });
      req.end();
      if (Date.now() > deadline && !settled) {
        settled = true;
        reject(new Error(`等待测试服务（端口 ${port}）启动超时：\n${output}`));
      }
    };
    attempt();
  });
}

function startServer(port, extraEnv) {
  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { child, ready: waitForServer(port, child) };
}

async function stopServer(server) {
  if (!server || server.child.exitCode !== null) return;
  server.child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolvePromise) => server.child.once('exit', resolvePromise)),
    new Promise((resolvePromise) => setTimeout(resolvePromise, 2500)),
  ]);
}

async function newPage(
  browser,
  host = 'word',
  { demo = true, viewport = { width: 400, height: 860 }, baseUrl = BASE_MAIN } = {},
) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    ignoreHTTPSErrors: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  // 演示模式不依赖 Office.js CDN；拦截它可以保证离线/CI 环境也稳定。
  await context.route('https://appsforoffice.microsoft.com/**', (route) => route.abort());
  const page = await context.newPage();
  page._pageErrors = [];
  page.on('pageerror', (error) => page._pageErrors.push(error.message));
  const query = `?host=${host}${demo ? '&demo=1' : ''}`;
  await page.goto(`${baseUrl}/${query}`, { waitUntil: 'domcontentloaded' });
  return { context, page };
}

async function waitForReady(page) {
  await page.waitForSelector('.app .context-card', { timeout: 12_000 });
  await page.waitForFunction(
    () => {
      const input = document.querySelector('.composer-input');
      const card = document.querySelector('.context-card');
      return Boolean(input && card && !document.querySelector('.boot-screen'));
    },
    undefined,
    { timeout: 12_000 },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector('.quick-action:not([disabled])', { timeout: 12_000 });
}

async function waitForToast(page, text) {
  await page.waitForFunction(
    (expected) => document.querySelector('.toast')?.textContent?.includes(expected),
    text,
    { timeout: 8_000 },
  );
}

async function assistantCount(page) {
  return page.locator('.message.assistant').count();
}

async function waitForNewDone(page, previousCount) {
  await page.waitForFunction(
    (previous) => document.querySelectorAll('.message.assistant[data-status="done"]').length > previous,
    previousCount,
    { timeout: 20_000 },
  );
}

async function screenshot(page, name) {
  await page.waitForTimeout(260);
  await page.screenshot({ path: join(SCREENSHOT_DIR, name), animations: 'disabled' });
}

async function assertNoHorizontalOverflow(page) {
  const sizes = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    bodyWidth: document.body.scrollWidth,
  }));
  assert.ok(
    sizes.documentWidth <= sizes.viewportWidth + 1 && sizes.bodyWidth <= sizes.viewportWidth + 1,
    `出现横向溢出：${JSON.stringify(sizes)}`,
  );
}

const results = [];

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}（${Date.now() - started}ms）`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log(`  ✗ ${name}`);
    console.error(error);
  }
}

async function main() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  ensureCertificates({ quiet: true });

  const executablePath = findChromium();
  if (!executablePath) {
    console.error('找不到 Chromium / Chrome。请设置 CHROMIUM_PATH，或执行 npx playwright install chromium。');
    process.exit(1);
  }
  console.log(`使用浏览器：${executablePath}`);

  const mainServer = startServer(MAIN_PORT, {
    MOCK_LLM: '1',
    MOCK_DELAY_MS: '10',
    LLM_API_KEY: '',
  });
  const errorServer = startServer(ERROR_PORT, {
    MOCK_LLM: '0',
    LLM_API_KEY: '',
    LLM_BASE_URL: 'http://127.0.0.1:9/v1',
  });
  const gatewayServer = startServer(GATEWAY_PORT, {
    MOCK_LLM: '0',
    LLM_API_KEY: 'gateway-server-key',
    LLM_MODEL: 'gateway-default-model',
    LLM_BASE_URL: 'http://127.0.0.1:9/v1',
  });

  const upstreamRequests = [];
  const upstreamModelRequests = [];
  const upstreamServer = createHttpServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      upstreamModelRequests.push({ url: req.url, auth: req.headers.authorization });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          data: [
            { id: 'gateway-model-b' },
            { id: 'gateway-default-model' },
            { id: 'gateway-model-a' },
          ],
        }),
      );
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(404);
      res.end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {
      body = {};
    }
    upstreamRequests.push({
      url: req.url,
      auth: req.headers.authorization,
      model: body.model,
    });
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    res.write('data: {"choices":[{"delta":{"content":"来自自定义 Base URL 的真实转发"}}]}\n\n');
    res.end('data: [DONE]\n\n');
  });
  await new Promise((resolve, reject) => {
    upstreamServer.once('error', reject);
    upstreamServer.listen(UPSTREAM_PORT, '127.0.0.1', () => resolve());
  });

  let browser;
  try {
    await Promise.all([mainServer.ready, errorServer.ready, gatewayServer.ready]);
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });

    await step('Word 欢迎页、上下文预览与开关', async () => {
      const { context, page } = await newPage(browser, 'word');
      try {
        await waitForReady(page);
        assert.match(await page.locator('.hero h1').innerText(), /把想法，写进/);
        assert.match(await page.locator('.context-title').innerText(), /当前选区/);
        assert.match(await page.locator('.context-detail').innerText(), /291 字 · 演示数据/);

        await page.locator('.context-summary').click();
        await page.waitForSelector('.context-preview-text');
        assert.match(await page.locator('.context-preview-text').innerText(), /2026 年第三季度业务复盘/);
        assert.match(await page.locator('.context-file').innerText(), /2026Q3_业务复盘\.docx/);
        await page.locator('.context-summary').click();

        await page.locator('.switch input').setChecked(false);
        assert.match(await page.locator('.context-state').innerText(), /未带入/);
        assert.match(await page.locator('.context-indicator').innerText(), /未带上下文/);
        await page.locator('.switch input').setChecked(true);
        assert.match(await page.locator('.context-state').innerText(), /已带入/);
        await screenshot(page, 'word-welcome.png');
      } finally {
        await context.close();
      }
    });

    await step('Word 快捷总结、Markdown 渲染、复制与插入', async () => {
      const { context, page } = await newPage(browser, 'word');
      try {
        await waitForReady(page);
        await page.locator('.quick-action').filter({ hasText: '总结要点' }).click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        const answer = await page.locator('.assistant-content').innerText();
        assert.match(answer, /演示模式/);
        assert.match(answer, /建议保留的要点/);
        assert.ok((await page.locator('.message.user .user-bubble').count()) === 1);
        const actions = await page.locator('.message-actions button').allInnerTexts();
        assert.ok(actions.includes('复制'));
        assert.ok(actions.includes('插入到文档'));
        assert.ok(actions.includes('替换选区'));
        await screenshot(page, 'word-chat.png');

        await page.locator('[data-testid="apply-word-insert"]').click();
        await waitForToast(page, '已模拟插入到文档');
        await page.locator('.action-icon-button').click();
        await waitForToast(page, '已复制到剪贴板');
        const clipboard = await page.evaluate(() => navigator.clipboard.readText());
        assert.match(clipboard, /建议保留的要点/);
      } finally {
        await context.close();
      }
    });

    await step('Word 手动输入、紧凑视口无横向溢出与设置持久化', async () => {
      const { context, page } = await newPage(browser, 'word');
      try {
        await waitForReady(page);
        await page.locator('.composer-input').fill('请用一句话说明这份文档的价值。');
        await page.keyboard.press('Enter');
        const previous = 0;
        await waitForNewDone(page, previous);
        assert.match(await page.locator('.user-bubble').innerText(), /一句话说明/);
        assert.match(await page.locator('.assistant-content').innerText(), /演示模式/);

        await page.setViewportSize({ width: 320, height: 720 });
        await page.waitForTimeout(250);
        await assertNoHorizontalOverflow(page);
        await page.locator('.header-new-chat').click();
        await page.waitForSelector('.welcome');
        await assertNoHorizontalOverflow(page);
        await page.setViewportSize({ width: 400, height: 860 });

        await page.locator('[data-testid="open-settings"]').click();
        await page.waitForSelector('.settings-panel');
        await page.waitForTimeout(350);
        assert.equal(await page.locator('[data-testid="settings-auto-open"]').isDisabled(), true);
        assert.match(await page.locator('.auto-open-row').innerText(), /浏览器预览/);
        await screenshot(page, 'settings.png');
        await page.locator('[data-testid="fetch-models"]').click();
        await page.waitForSelector('[data-testid="models-error"]');
        assert.match(await page.locator('[data-testid="models-error"]').innerText(), /演示模式/);
        await page.locator('#settings-base-url').fill('ftp://example.com/v1');
        await page.locator('[data-testid="save-settings"]').click();
        await page.waitForSelector('.field-error');
        assert.match(await page.locator('.field-error').innerText(), /http/);
        assert.ok(await page.locator('.settings-panel').isVisible());
        await page.locator('#settings-base-url').fill('https://api.openai.com/v1/');
        await page.locator('#settings-model').fill('deepseek-chat-demo');
        await page.locator('#settings-key').fill('sk-local-test');
        await page.locator('[data-testid="save-settings"]').click();
        await waitForToast(page, '设置已保存');
        await page.waitForSelector('.settings-panel', { state: 'detached' });

        await page.locator('[data-testid="open-settings"]').click();
        await page.waitForSelector('.settings-panel');
        await page.waitForFunction(
          () => document.querySelector('#settings-base-url')?.value === 'https://api.openai.com/v1',
          undefined,
          { timeout: 4_000 },
        );
        assert.equal(await page.locator('#settings-base-url').inputValue(), 'https://api.openai.com/v1');
        assert.equal(await page.locator('#settings-model').inputValue(), 'deepseek-chat-demo');
        assert.equal(await page.locator('#settings-key').inputValue(), 'sk-local-test');
        assert.match(await page.locator('.settings-info').innerText(), /当前使用地址[\s\S]*https:\/\/api\.openai\.com\/v1/);
        await page.keyboard.press('Escape');
        await page.waitForSelector('.settings-panel', { state: 'detached' });
        assert.ok(page._pageErrors.length === 0, `页面脚本错误：${page._pageErrors.join(' | ')}`);
      } finally {
        await context.close();
      }
    });

    await step('Word 校对结果条目可点击“定位”', async () => {
      const { context, page } = await newPage(browser, 'word');
      try {
        await waitForReady(page);
        await page.locator('.composer-input').fill('查找错别字');
        await page.locator('[data-testid="send-button"]').click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        assert.match(await page.locator('.assistant-content').innerText(), /校对结果/);
        const locateButtons = page.locator('[data-testid="locate-button"]');
        assert.equal(await locateButtons.count(), 3);
        assert.deepEqual(await locateButtons.allInnerTexts(), ['定位', '定位', '定位']);
        assert.equal(
          await locateButtons.first().getAttribute('data-locate-target'),
          '企业服务业务贡献了 62% 的新增收入',
        );
        await screenshot(page, 'word-locate.png');
        await locateButtons.first().click();
        await waitForToast(page, '演示模式：已模拟在 Word 文档中定位到');
        assert.ok(page._pageErrors.length === 0, `页面脚本错误：${page._pageErrors.join(' | ')}`);
      } finally {
        await context.close();
      }
    });

    await step('Word 可添加/移除截图并通过附件发送给模型', async () => {
      const { context, page } = await newPage(browser, 'word');
      try {
        await waitForReady(page);
        const imageInput = page.locator('[data-testid="image-file-input"]');
        // 非图片文件被拒绝，不会进入附件列表。
        await imageInput.setInputFiles({
          name: 'notes.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('not an image'),
        });
        await waitForToast(page, '仅支持 PNG、JPEG、WebP 图片');
        assert.equal(await page.locator('.attachment-chip').count(), 0);
        await page.locator('.toast-close').click();
        await page.waitForSelector('.toast', { state: 'detached' });

        const png = {
          name: 'receipt.png',
          mimeType: 'image/png',
          buffer: readFileSync(resolve(PROJECT_ROOT, 'tests', 'fixtures', 'receipt.png')),
        };
        await imageInput.setInputFiles(png);
        await page.waitForSelector('.attachment-chip img');
        assert.equal(await page.locator('.attachment-chip').count(), 1);
        assert.equal(await page.locator('[data-testid="send-button"]').isEnabled(), true);
        await screenshot(page, 'image-attach.png');

        // 可以移除后再重新添加。
        await page.locator('.attachment-remove').click();
        assert.equal(await page.locator('.attachment-chip').count(), 0);
        await imageInput.setInputFiles(png);
        await page.waitForSelector('.attachment-chip img');

        // 不输入文字时，仅发送图片会自动附带默认分析指令。
        await page.locator('[data-testid="send-button"]').click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        assert.equal(await page.locator('.user-bubble-images img').count(), 1);
        assert.match(await page.locator('.user-bubble-text').innerText(), /请分析这张图片（截图）的内容/);
        assert.match(await page.locator('.assistant-content').innerText(), /已收到 1 张图片/);
        assert.equal(await page.locator('.attachment-chip').count(), 0);
        assert.ok(page._pageErrors.length === 0, `页面脚本错误：${page._pageErrors.join(' | ')}`);
      } finally {
        await context.close();
      }
    });

    await step('Excel 校对结果条目可点击“定位”', async () => {
      const { context, page } = await newPage(browser, 'excel');
      try {
        await waitForReady(page);
        await page.locator('.composer-input').fill('查找错别字');
        await page.locator('[data-testid="send-button"]').click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        assert.match(await page.locator('.assistant-content').innerText(), /校对结果/);
        const locateButtons = page.locator('[data-testid="locate-button"]');
        assert.equal(await locateButtons.count(), 2);
        assert.equal(await locateButtons.first().getAttribute('data-locate-target'), '星河 CRM');
        await locateButtons.first().click();
        await waitForToast(page, '演示模式：已模拟在 Excel 工作表中定位到');
        assert.ok(page._pageErrors.length === 0, `页面脚本错误：${page._pageErrors.join(' | ')}`);
      } finally {
        await context.close();
      }
    });

    await step('PowerPoint 校对结果条目可点击“定位”', async () => {
      const { context, page } = await newPage(browser, 'powerpoint');
      try {
        await waitForReady(page);
        await page.locator('.composer-input').fill('查找错别字');
        await page.locator('[data-testid="send-button"]').click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        assert.match(await page.locator('.assistant-content').innerText(), /校对结果/);
        const locateButtons = page.locator('[data-testid="locate-button"]');
        assert.equal(await locateButtons.count(), 2);
        assert.equal(
          await locateButtons.first().getAttribute('data-locate-target'),
          '让每一份文档都会思考',
        );
        await locateButtons.first().click();
        await waitForToast(page, '演示模式：已模拟在 PowerPoint 演示文稿中定位到');
        assert.ok(page._pageErrors.length === 0, `页面脚本错误：${page._pageErrors.join(' | ')}`);
      } finally {
        await context.close();
      }
    });

    await step('Excel 表格渲染、写入新工作表与确认后覆盖选区', async () => {
      const { context, page } = await newPage(browser, 'excel');
      try {
        await waitForReady(page);
        assert.match(await page.locator('.hero h1').innerText(), /让数据/);
        assert.match(await page.locator('.context-detail').innerText(), /A1:D7 · 7 行 × 4 列/);
        await page.locator('.quick-action').filter({ hasText: '分析数据' }).click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        assert.ok((await page.locator('.markdown table').count()) === 1);
        assert.match(await page.locator('.assistant-content').innerText(), /示例分析/);
        const actions = await page.locator('.message-actions button').allInnerTexts();
        assert.ok(actions.includes('写入新工作表'));
        assert.ok(actions.includes('写入所选区域'));
        await screenshot(page, 'excel-chat.png');

        await page.locator('[data-testid="apply-excel-new-sheet"]').click();
        await waitForToast(page, '已模拟在新工作表中写入表格');

        await page.locator('[data-testid="apply-excel-write-selection"]').click();
        await page.waitForSelector('.confirm-dialog');
        assert.match(await page.locator('.confirm-dialog').innerText(), /写入当前选区/);
        await screenshot(page, 'excel-confirm.png');
        await page.locator('.confirm-dialog .button.ghost').click();
        await page.waitForSelector('.confirm-dialog', { state: 'detached' });

        await page.locator('[data-testid="apply-excel-write-selection"]').click();
        await page.locator('[data-testid="confirm-write"]').click();
        await waitForToast(page, '已模拟写入所选区域');
      } finally {
        await context.close();
      }
    });

    await step('PowerPoint 停止生成、重新生成大纲与新增幻灯片', async () => {
      const { context, page } = await newPage(browser, 'powerpoint');
      try {
        await waitForReady(page);
        assert.match(await page.locator('.hero h1').innerText(), /把灵感/);
        await page.locator('.quick-action').filter({ hasText: '生成大纲' }).click();
        await page.waitForSelector('.send-button.is-stop');
        await page.locator('.send-button.is-stop').click();
        await page.waitForSelector('.message.assistant[data-status="stopped"]', { timeout: 8_000 });
        assert.match(await page.locator('.message.assistant .status-pill').innerText(), /已停止/);

        await page.locator('.header-new-chat').click();
        await page.waitForSelector('.welcome');
        await page.locator('.quick-action').filter({ hasText: '生成大纲' }).click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        assert.ok((await page.locator('.markdown h2').count()) >= 2);
        const actions = await page.locator('.message-actions button').allInnerTexts();
        assert.ok(actions.includes('生成幻灯片'));
        await screenshot(page, 'ppt-chat.png');
        await page.locator('[data-testid="apply-ppt-new-slides"]').click();
        await waitForToast(page, '已模拟生成幻灯片');
      } finally {
        await context.close();
      }
    });

    await step('缺少密钥时展示错误卡片，并可打开设置', async () => {
      const { context, page } = await newPage(browser, 'word', { demo: false, baseUrl: BASE_ERROR });
      try {
        await waitForReady(page);
        await page.locator('.composer-input').fill('你好');
        await page.locator('[data-testid="send-button"]').click();
        await page.waitForSelector('.message.assistant[data-status="error"]', { timeout: 12_000 });
        const errorText = await page.locator('.message-error').innerText();
        assert.match(errorText, /尚未配置模型密钥/);
        await page.locator('.message-error .text-button').filter({ hasText: '检查设置' }).click();
        await page.waitForSelector('.settings-panel');
        assert.match(await page.locator('.settings-panel').innerText(), /模型与密钥/);
      } finally {
        await context.close();
      }
    });

    await step('Office 环境下可在设置中开关“打开文档时自动打开智办 AI”', async () => {
      const context = await browser.newContext({
        viewport: { width: 400, height: 860 },
        ignoreHTTPSErrors: true,
      });
      await context.route('https://appsforoffice.microsoft.com/**', (route) => route.abort());
      const page = await context.newPage();
      page._pageErrors = [];
      page.on('pageerror', (error) => page._pageErrors.push(error.message));
      await page.addInitScript(() => {
        const settingsStore = {};
        window.__zhibanAutoOpenWrites = [];
        window.__zhibanSettingsStore = settingsStore;
        window.Office = {
          AsyncResultStatus: { Succeeded: 'succeeded', Failed: 'failed' },
          onReady(callback) {
            const info = { host: 'Excel', platform: 'Mac' };
            if (typeof callback === 'function') callback(info);
            return Promise.resolve(info);
          },
          context: {
            host: 'Excel',
            document: {
              settings: {
                get(name) {
                  return settingsStore[name];
                },
                set(name, value) {
                  settingsStore[name] = value;
                },
                saveAsync(callback) {
                  window.__zhibanAutoOpenWrites.push(settingsStore['Office.AutoShowTaskpaneWithDocument']);
                  callback({ status: 'succeeded' });
                },
              },
            },
            requirements: { isSetSupported: () => true },
          },
        };
      });
      await page.goto(`${BASE_MAIN}/?host=excel`, { waitUntil: 'domcontentloaded' });
      try {
        await page.waitForSelector('.app .context-card', { timeout: 12_000 });
        await page.locator('[data-testid="open-settings"]').click();
        await page.waitForSelector('.settings-panel');
        const toggle = page.locator('[data-testid="settings-auto-open"]');
        assert.equal(await toggle.isDisabled(), false);
        assert.equal(await toggle.isChecked(), false);
        assert.match(await page.locator('.auto-open-row').innerText(), /仅对当前文档生效/);
        await toggle.check();
        await page.locator('[data-testid="save-settings"]').click();
        await waitForToast(page, '已开启自动打开');
        await page.waitForSelector('.settings-panel', { state: 'detached' });
        assert.equal(
          await page.evaluate(() => window.__zhibanSettingsStore['Office.AutoShowTaskpaneWithDocument']),
          true,
        );
        assert.deepEqual(await page.evaluate(() => window.__zhibanAutoOpenWrites), [true]);

        await page.locator('[data-testid="open-settings"]').click();
        await page.waitForSelector('.settings-panel');
        await page.waitForFunction(
          () => document.querySelector('[data-testid="settings-auto-open"]')?.checked === true,
          undefined,
          { timeout: 4_000 },
        );
        await page.locator('[data-testid="settings-auto-open"]').uncheck();
        await page.locator('[data-testid="save-settings"]').click();
        await waitForToast(page, '已关闭自动打开');
        await page.waitForSelector('.settings-panel', { state: 'detached' });
        assert.equal(
          await page.evaluate(() => window.__zhibanSettingsStore['Office.AutoShowTaskpaneWithDocument']),
          false,
        );
        assert.deepEqual(await page.evaluate(() => window.__zhibanAutoOpenWrites), [true, false]);
        assert.ok(page._pageErrors.length === 0, `页面脚本错误：${page._pageErrors.join(' | ')}`);
      } finally {
        await context.close();
      }
    });

    await step('设置中的 Base URL 真正覆盖服务端地址并完成流式请求', async () => {
      const { context, page } = await newPage(browser, 'word', { baseUrl: BASE_GATEWAY });
      try {
        await waitForReady(page);
        await page.locator('[data-testid="open-settings"]').click();
        await page.waitForSelector('.settings-panel');
        await page.locator('#settings-base-url').fill(`http://127.0.0.1:${UPSTREAM_PORT}/v1/`);
        await page.locator('[data-testid="fetch-models"]').click();
        await page.waitForSelector('[data-testid="model-picker"]');
        assert.equal(await page.locator('[data-testid="model-option"]').count(), 3);
        assert.deepEqual(await page.locator('[data-testid="model-option"]').allInnerTexts(), [
          'gateway-default-model',
          'gateway-model-a',
          'gateway-model-b',
        ]);
        assert.match(await page.locator('.model-count').innerText(), /找到 3 个模型/);
        await screenshot(page, 'models-picker.png');
        await page
          .locator('[data-testid="model-option"]')
          .filter({ hasText: 'gateway-model-b' })
          .click();
        assert.equal(await page.locator('#settings-model').inputValue(), 'gateway-model-b');
        assert.deepEqual(upstreamModelRequests, [
          { url: '/v1/models', auth: 'Bearer gateway-server-key' },
        ]);
        await page.locator('[data-testid="save-settings"]').click();
        await waitForToast(page, '设置已保存');
        await page.waitForSelector('.settings-panel', { state: 'detached' });

        await page.locator('.composer-input').fill('请确认自定义地址可用');
        await page.locator('[data-testid="send-button"]').click();
        await page.waitForFunction(
          () => document.querySelectorAll('.message.assistant[data-status="done"]').length === 1,
          undefined,
          { timeout: 20_000 },
        );
        assert.match(await page.locator('.assistant-content').innerText(), /来自自定义 Base URL 的真实转发/);
        assert.equal(upstreamRequests.length, 1);
        assert.deepEqual(upstreamRequests[0], {
          url: '/v1/chat/completions',
          auth: 'Bearer gateway-server-key',
          model: 'gateway-model-b',
        });
      } finally {
        await context.close();
      }
    });
  } finally {
    if (browser) await browser.close();
    await Promise.all([
      stopServer(mainServer),
      stopServer(errorServer),
      stopServer(gatewayServer),
      new Promise((resolve) => upstreamServer.close(() => resolve())),
    ]);
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\nE2E：${results.length - failed.length} 通过，${failed.length} 失败。截图输出到 docs/screenshots/。`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
