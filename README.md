# 智办 AI · Microsoft Office 大模型插件

[![License: MIT](https://img.shields.io/badge/License-MIT-2ea44f.svg)](LICENSE)
[![Node.js ≥ 20.19](https://img.shields.io/badge/Node.js-%E2%89%A520.19-3c873a.svg)](https://nodejs.org/)
[![Office Add-in](https://img.shields.io/badge/Office-Word%20%7C%20Excel%20%7C%20PowerPoint-123c33.svg)](#功能)
[![Tests](https://img.shields.io/badge/tests-84%20unit%20%2B%2012%20e2e-blue.svg)](#测试与验证)

在 **Word、Excel、PowerPoint** 的任务窗格里直接对话。插件读取你允许发送的当前内容，流式生成回答，并根据宿主把结果插入文档、写入工作表或生成幻灯片。

后端只做一件事：把请求转发给任意兼容 OpenAI Chat Completions 的模型服务（DeepSeek、OpenAI、Ollama、自建网关等）。没有绑定单一模型厂商。

**目录：** [功能](#功能) · [快速开始](#快速开始) · [在 Office 中安装与使用](#在-office-中安装与使用) · [密钥与隐私](#密钥与隐私) · [配置项](#配置项) · [架构](#架构) · [测试与验证](#测试与验证) · [常见问题](#常见问题)

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/word-welcome.png" width="260" alt="Word 欢迎页"/><br/><sub>Word · 欢迎页与上下文卡片</sub></td>
    <td align="center"><img src="docs/screenshots/excel-chat.png" width="260" alt="Excel 对话"/><br/><sub>Excel · Markdown 表格回答与写入操作</sub></td>
    <td align="center"><img src="docs/screenshots/ppt-chat.png" width="260" alt="PowerPoint 对话"/><br/><sub>PowerPoint · 大纲回答与生成幻灯片</sub></td>
  </tr>
</table>

> 截图来自仓库的演示模式（`MOCK_LLM=1`），所以回答中会明确提示“演示模式”。配置真实模型后，回答由你选择的模型生成。

## 功能

- **一个插件覆盖三端 Office**：Word、Excel、PowerPoint 共用同一个任务窗格与清单，无需分别维护三套前端。
- **上下文感知**
  - Word：优先读取当前选区；没有选中文字时读取整篇文档。
  - Excel：选中多个单元格时读取选区；只选一个单元格时读取工作表已用区域。
  - PowerPoint：读取当前选中的幻灯片上的文本形状。
- **流式对话**：SSE 流式输出、停止生成、失败重试、新建对话、最多 18 条历史消息随请求发送。
- **获取可用模型**：任务窗格设置里点击“获取可用模型”，按当前 Base URL 与 API Key 调用 OpenAI 兼容的 `GET /models`，列出结果并点选填入模型名称。
- **截图 / 图片分析**：在输入框工具栏点击「图片」选择文件，或直接在输入框中粘贴截图（PNG、JPEG、WebP）。最多 4 张、单张 ≤ 3 MB、总计 ≤ 8 MB；图片随当前消息以 OpenAI 兼容的 `image_url` 内容块发送给所选模型，可识别截图中的表格、图表、报错或文字。
- **三端校对结果点击定位**：回答列表中的校对条目如果带有原文引句（或“第 X 条”等位置线索），会先用生成回答时的上下文核对引文，核对通过的显示「定位」按钮；点击后 Word 会选中并滚动到原文，Excel 会切换到对应工作表并选中单元格，PowerPoint 会选中对应幻灯片及文本框。
- **三端不同的落盘动作**
  - Word：插入到文档（选区之后 / 光标处）、替换选区。
  - Excel：写入新工作表（自动命名为 `AI 输出 HHMMSS`）、写入当前选区（二次确认）。
  - PowerPoint：按 `## 标题` 分页，在当前页之后生成新页面。
- **适配模型输出的结构**
  - Markdown 表格 → 可直接写入 Excel 的矩形数据；
  - `## 标题` + `- 要点` → 新幻灯片；
  - Markdown → 清理后的 Word 纯文本。
- **密钥策略灵活**
  - 服务端 `.env` 配置全局 `LLM_API_KEY`；
  - 或由用户在任务窗格设置里填写自己的 Key（BYOK）；
  - 浏览器 Key 优先于服务端 Key，服务端不会持久化浏览器 Key。
- **零配置演示模式**：没有 `.env`、没有 Key 时，`pnpm dev` / `pnpm start` 会自动启用本地示例回答，用来验证完整交互与写入流程。
- **打开插件时才按需启动（macOS）**：一键安装按需启动配置后，无需打开终端；它**不会在登录 macOS 时启动 Node 服务**，只在 `localhost:3001` 待命。Office 插件访问时才由 launchd 唤起代理和本地 HTTPS 服务，异常退出后下一次访问自动恢复。
- **面向任务窗格的界面**：支持 320px 起的窄栏、键盘发送、上下文预览/开关/刷新、可关闭的提示条、基础无障碍语义。

## 快速开始

环境要求：**Node.js ≥ 20.19**、**pnpm 11**。本项目在 Node 24.22 / pnpm 11.28 上完成验证。

### 打开 Office 插件时才启动本地服务（macOS，推荐）

**全新电脑 / 首次从 GitHub clone**：先准备本地 HTTPS 证书，再运行一次安装脚本：

```bash
cd zhiban-office-ai

# 首次在一台新电脑上使用前：生成并信任本地 HTTPS 证书（Office 任务窗格要求 HTTPS）
pnpm certs
pnpm trust-cert

# 安装按需启动配置；首次会自动安装依赖并构建
./install-on-demand.command
```

仓库不包含 `node_modules`、`dist`、`.env` 和 `.cert`（均由 `.gitignore` 排除）。`install-on-demand.command` 首次运行时会自动检测：缺少依赖时使用已安装的 pnpm（或本机可用运行时）安装，缺少 `dist` 时执行类型检查与构建，然后注册按需服务。没有 `.env` 时会自动进入演示模式。

它**不是开机启动 Node 服务**，而是安装一套按需唤起的配置：

- 把运行所需副本（含 `.env`、`.cert`、`dist`、`node_modules`）同步到 `~/Library/Application Support/ZhibanAI/`（macOS 不允许 launchd 后台任务直接读取 `~/Documents` 里的项目目录）；
- 注册 `~/Library/LaunchAgents/com.zhiban.office-ai.on-demand.plist`，用 launchd 的 `Sockets` 功能让系统只在 `localhost:3001` 待命监听（此时没有 Node 进程）；
- 编译并安装一个透明 TCP 代理 `launchd-proxy`。**只有 Office 插件访问 3001 时**，launchd 才运行代理，代理再启动真正的 HTTPS Node 服务（内部端口 `127.0.0.1:39870`）并转发连接。TLS 不终止，浏览器看到的仍是 `https://localhost:3001`；
- 安装脚本会做一次连接验证，验证完成后结束本次唤起的进程，回到休眠待命状态。

之后只需打开 Office 插件，本地服务会自动启动；**不需要保持终端窗口，也不需要再运行 `./dev.sh`，更不会随 macOS 登录就运行 Node 服务。**

```bash
./on-demand-status.command       # 查看按需配置、待命监听和当前后端是否运行
./uninstall-on-demand.command    # 彻底卸载按需配置并停止服务
```

日志在 `~/Library/Logs/ZhibanAI/on-demand.out.log` 和 `on-demand.err.log`。**修改项目里的 `.env`、重新构建前端或修改清单后，再运行一次 `./install-on-demand.command` 即可同步并重启；**按需服务读取的是 Application Support 里的运行副本，不是原始项目目录。

> 按需启动配置只支持 macOS。打开过插件后 Node 服务会继续运行；`./stop.sh` 会结束本轮服务但保留按需配置（下次打开插件仍会自动启动），`./uninstall-on-demand.command` 才会取消按需配置。

### 没有全局 pnpm？用项目自带启动脚本

如果终端提示 `zsh: command not found: pnpm`，**不需要单独安装 pnpm 或 Node.js**：项目根目录的 `dev.sh` 会自动寻找本机可用的 Node.js（包括 DeepSeek Harness 自带的运行时），并在需要时自动安装依赖。

```bash
cd zhiban-office-ai
./dev.sh
```

如果脚本没有执行权限，可以运行 `sh dev.sh`。启动后保持这个终端窗口开启，然后在浏览器打开 <https://localhost:3001/?host=word&demo=1> 即可预览；默认是演示模式，不需要 API Key。

需要生产式运行时，先运行过 `./dev.sh` 或 `pnpm build`，再执行 `./start.sh`（等价于 `pnpm build && pnpm start`）。

> 启动脚本可用 `DSH_NODE=/path/to/node` 指定 Node.js，或设置 `CHROMIUM_PATH` 给端到端测试使用。

### 使用 pnpm 的标准流程

```bash
cd zhiban-office-ai
pnpm install

# 1. 准备本地 HTTPS 证书（Office 插件要求 HTTPS；证书只对 localhost 有效）
pnpm certs
pnpm trust-cert

# 2. 零配置启动：默认进入演示模式，无需 API Key
pnpm dev
```

启动后：

- 任务窗格 / 开发地址：<https://localhost:3001>
- 内部 API：`http://127.0.0.1:3002`（由 Vite 的 `/api` 代理，只监听回环地址）
- 普通浏览器预览：`https://localhost:3001/?host=word&demo=1`，把 `word` 换成 `excel` 或 `powerpoint` 即可查看三端首页

> 直接打开 <https://localhost:3001/> 且不在 Office 中时，插件会等待 Office.js 握手约 4 秒后回退到浏览器演示模式。想立即预览请加上 `?demo=1`。

### 接入真实模型

```bash
cp .env.example .env
# 编辑 .env：填写 LLM_API_KEY（推荐）、LLM_BASE_URL、LLM_MODEL，并保持 MOCK_LLM=0
pnpm dev
# 或者：./dev.sh
```

最小真实配置示例：

```dotenv
LLM_BASE_URL=https://api.deepseek.com
LLM_MODEL=deepseek-chat
LLM_API_KEY=sk-your-key
MOCK_LLM=0
```

常见 OpenAI 兼容服务：

| 服务 | `LLM_BASE_URL` | `LLM_MODEL` 示例 | 说明 |
| --- | --- | --- | --- |
| DeepSeek | `https://api.deepseek.com` | `deepseek-chat` | 默认配置；接口地址也支持以 `/chat/completions` 结尾的完整地址 |
| OpenAI | `https://api.openai.com/v1` | `gpt-4.1-mini`（以账号可用模型为准） | 使用自己的 Key；模型名称以服务商当前文档为准 |
| Ollama 本地模型 | `http://127.0.0.1:11434/v1` | `qwen2.5:7b`（以已拉取模型为准） | `LLM_API_KEY` 可填任意非空占位值，如 `ollama` |
| 自建 / 其他网关 | 兼容 OpenAI 的 `/v1` 地址 | 网关提供的模型名 | 需支持 `stream: true` 的 `/chat/completions` |

也可以不配置 `LLM_API_KEY`，启动后在任务窗格右上角打开设置，填写浏览器端 Key（见下文“密钥与隐私”）。

### 在任务窗格里修改 Base URL

任务窗格右上角的 **设置（齿轮）→ Base URL** 可以直接修改模型服务地址，无需编辑 `.env` 或重启服务：

- **留空**：使用服务端默认地址（`.env` 的 `LLM_BASE_URL`，未配置时为 `https://api.deepseek.com`）。
- **填写地址**：例如 `https://api.openai.com/v1` 或 `http://127.0.0.1:11434/v1`。保存时会去掉首尾空格与末尾多余的 `/`；地址已经以 `/chat/completions` 结尾也可以直接填写。
- **优先级**：请求体中的自定义 Base URL > 服务端 `LLM_BASE_URL`；同样，浏览器里填写的 API Key > 服务端 `LLM_API_KEY`。
- **保存位置**：自定义 Base URL 与模型名保存在当前浏览器（`localStorage`）中；API Key 按“在此设备记住密钥”开关存入 `localStorage` 或 `sessionStorage`。不会写入服务端文件。
- **演示模式限制**：如果服务端以 `MOCK_LLM=1` 运行，回答始终来自本地示例，设置里的 Base URL / Key 不会真正调用外部模型；需要把 `.env` 的 `MOCK_LLM` 改为 `0` 并重启服务。
- **安全提醒**：Base URL 由本机服务代为请求，因此只填写你信任的模型服务；你的 API Key 会随请求发送到该地址。出于安全考虑，地址不能包含用户名/密码、查询参数（`?`）或 `#` 片段。

**获取可用模型**：在“模型名称”下方点击“获取可用模型”，插件会通过本地服务请求当前 Base URL 的 `/models` 接口（例如 `https://api.relaycore.cn/v1/models`），把返回的模型去重、按字母排序后列在面板中，点击任意一项即可填入“模型名称”。查询时使用浏览器里填写的 API Key，留空则使用服务端 `LLM_API_KEY`。如果服务商不提供 `/models`、返回空列表或报错，面板会显示具体原因，你仍然可以手动填写模型名称。演示模式（`MOCK_LLM=1`）下不会请求上游，会提示先关闭演示模式。

<img src="docs/screenshots/models-picker.png" width="360" alt="获取可用模型面板"/>

### 生产式本地运行

```bash
pnpm build
pnpm start
# 或者（已有构建产物时）：./start.sh
```

`pnpm start` / `./start.sh` 会在 `https://localhost:3001` 同时提供构建后的前端和 API。没有 `.env` / Key 时也会自动进入演示模式；生产式运行不会启用 Vite 热更新。

> 服务端口默认固定为 `3001`，`manifest.xml` 中的来源地址、图标、帮助链接也都指向 `https://localhost:3001`。如修改 `PORT`，需要同步替换 `manifest.xml` 里的所有 `localhost:3001`，并重新运行 `pnpm sideload`。

### 服务端在哪里？怎么关闭？

这个插件**没有云端服务端**，所谓“服务端”就是本机运行的 Node 进程。有三种运行方式：

| 模式 | 启动方式 | 任务窗格 / UI | API |
| --- | --- | --- | --- |
| 打开插件时按需启动（推荐） | 一次性运行 `./install-on-demand.command`，之后打开 Office 插件自动启动 | `https://localhost:3001`（由 launchd 唤醒代理） | 同一端口 `/api`（代理到内部 `127.0.0.1:39870`） |
| 开发模式 | `./dev.sh`（需要开着终端） | `https://localhost:3001`（Vite） | `http://127.0.0.1:3002`（由 Vite 代理 `/api`） |
| 生产式前台 | `./start.sh`（需要开着终端） | `https://localhost:3001`（同一个 Node 服务） | 同一端口的 `/api` |

**关闭方法（任选一种）：**

1. 切换到运行 `./dev.sh` / `./start.sh` 的那个终端窗口，按 `Ctrl + C`；看到命令提示符回来后，Vite 与 API 就已停止。
2. 按需启动模式下，在项目目录运行 `./stop.sh`：结束本轮已唤起的代理和 Node 后端，但保留 launchd 的按需待命配置；下次打开 Office 插件仍会自动启动。
3. 永久关闭按需启动：运行 `./uninstall-on-demand.command`（会停止服务并从 `~/Library/LaunchAgents` 删除按需配置，同时清理运行副本）。
4. 终端被直接关掉时子进程一般也会结束；如果端口仍被占用，再运行 `./stop.sh`。

确认是否已停止：

```bash
lsof -nP -iTCP:3001 -iTCP:3002 -sTCP:LISTEN
```

按需启动模式：`./on-demand-status.command` 显示“当前后端 Node 服务：未运行”且 `lsof -nP -iTCP:39870 -sTCP:LISTEN` 没有输出，说明本轮服务已停止；launchd 仍会在下次打开插件时自动唤起。手动模式：`lsof -nP -iTCP:3001 -iTCP:3002 -sTCP:LISTEN` 没有输出即已关闭。Office 应用本身不需要退出。

## 在 Office 中安装与使用

### macOS 侧载

```bash
# 有全局 pnpm 时：
pnpm sideload
# 没有 pnpm 时：
./sideload.sh
```

脚本会把 `manifest.xml` 复制成 `ZhibanAI.manifest.xml` 到本机 Word / Excel / PowerPoint 的 `wef` 目录。完成后：

1. 保持 `./dev.sh`（或 `pnpm dev` / `./start.sh`）在运行；
2. 重启 Word / Excel / PowerPoint；
3. 在“开始”选项卡中找到“**打开智办 AI**”，点击即可打开右侧任务窗格。

卸载侧载清单：

```bash
pnpm unsideload
# 或没有 pnpm 时：
./sideload.sh --remove
```

如果侧载报 `EPERM`（macOS 隐私权限阻止脚本写入 Office 容器），**推荐先运行访达侧载助手**：

```bash
./sideload-finder.command
```

它会请访达把清单复制到三个 Office 容器；首次运行时 macOS 可能询问“终端想要控制访达”，点击“好”即可。如果系统不允许访达自动化，再任选其一：

- 给终端（或运行插件的宿主应用）开启“系统设置 → 隐私与安全性 → 完全磁盘访问权限”，再运行 `./sideload.sh`（或 `pnpm sideload`）；
- 或使用 Office 界面手动上传：在 Word / Excel / PowerPoint 中打开“插入 → 获取加载项 → 我的加载项 → 上传我的加载项”（新版界面也可能是“开始 → 加载项 → 更多加载项 → 我的加载项 → 上传我的加载项”），选择本项目的 `manifest.xml`。

### Windows / 其他平台

`sideload.sh` / `pnpm sideload` 只针对 macOS 容器目录。其他平台请使用 Office 的“上传我的加载项”选择 `manifest.xml`，或按所在环境的共享文件夹目录配置侧载。清单本身已通过 Microsoft 的 `office-addin-manifest` 校验。

### 校对结果“点击定位”（Word / Excel / PowerPoint）

在 Word、Excel 或 PowerPoint 里让 AI 校对/审阅后，回答中的列表条目会自动识别可定位的内容，并在末尾显示带准星图标的 **定位** 按钮。三种宿主都遵循同一原则：

- **只使用修改前的原文引句**：例如条目 `“本合价款” → 应为“本合同价款”`，会搜索原文所在的引句，不会把箭头后的替换文字当成原文；
- **省略号与格式差异**：引文里有 `……` 时会拆出较长的可搜索片段，并兼容省略号、空格、标点与全半角差异；
- **先用生成回答时的上下文核对引文**：每条原文引句会与当时的文档/工作表/幻灯片上下文做归一化比对（忽略空格、标点与全半角差异）。校对类回答中引文不在上下文里的条目会显示「原文未找到」并禁用定位，避免把模型误报的内容定位到错误位置；分析/总结类回答里的格式术语引号（例如“短日期”）不会被当作校对警告。上下文被截断时也可能显示“原文未找到”，请人工核对。
- **引文失败不乱跳**：有原文引句的条目只搜索引句及其片段；找不到时弹出未找到提示并取消跳转，不会退回到条款标题。
- **无引文的建议**：只有明显属于校对建议且带“第 X 条”的条目才会按条款编号定位，按钮显示「定位条款」；普通总结列表不会出现按钮。

| 宿主 | 点击「定位」后的行为 |
| --- | --- |
| **Word** | 通过 `body.search(...)` 搜索完整引句、去符号版本、高辨识度片段及分句片段（例如跨表格单元格的 `传真/固话 09982592896` 会改搜号码 `09982592896`），选中第一处匹配并自动滚动到可见位置；多处匹配时提示“共 N 处，已跳到第 1 处”。 |
| **Excel** | 优先搜索当前活动工作表，再按顺序搜索其他可见工作表。先使用原生 `findOrNullObject` 查找完整引句/高辨识度片段；未命中时，对不超过 60,000 个单元格的已用区域做归一化文本扫描，处理空格、标点、全半角差异。命中后自动激活对应工作表并选中匹配单元格。 |
| **PowerPoint** | 优先从当前选中的幻灯片开始搜索，再遍历全部幻灯片；在文本框、占位符、自选图形和标注的文字中做归一化匹配，命中后选中对应幻灯片并高亮包含原文的文本框。需要 PowerPointApi 1.5；表格、图表、SmartArt 中的文字不参与搜索。 |

**定位只改变选区/选中状态，不会修改文档内容。** 如果所有候选都没有找到，会弹出错误提示。浏览器演示模式会模拟三端的定位提示，不会移动真实光标。

此外，在任一宿主中发送“查找错别字 / 校对 / 纠错”等请求时，都会附加更严格的校对提示：要求逐字引用原文、只有原文确实连续出现两次及以上才能报告“重复字”、不得虚构原文中没有的字词，并区分确定错误与用词建议。本机已用一份机械设备租赁合同实测，修正了模型把原文只出现一次的“加盖”误报为“加盖加盖”的问题；所有保留的引文条目都能在合同上下文中核对通过。

<img src="docs/screenshots/word-locate.png" width="360" alt="Word 校对条目定位按钮"/>

### 截图与图片分析

1. 在 Word、Excel 或 PowerPoint 的任务窗格中，点击输入框左下角的 **图片** 按钮，选择 PNG / JPEG / WebP 图片（支持一次多选）；也可以复制截图后，在输入框里直接粘贴（`⌘V` / `Ctrl+V`）。
2. 已添加的图片会显示为缩略图，可点击右上角 `×` 移除。最多添加 **4 张**，单张不超过 **3 MB**，总计不超过 **8 MB**。
3. 输入问题后发送，例如“分析这张截图的表格数据”“这张报错怎么解决”“把图里的文字整理成表格”。不输入文字直接发送图片时，会自动使用“请分析这张图片（截图）的内容。”作为提问。
4. 图片与当前输入的问题一起发送给当前配置的模型（`messages` 最后一条用户消息的 `image_url` 内容块）。请使用支持视觉输入的模型；本机实测 `DeepSeek V4.1 Flash` 可正确识别图片中的日期和金额，也兼容其他支持 OpenAI `image_url` 格式的视觉模型。
5. 图片只随**当前这条消息**发送一次；后续对话历史只重发文字，不重复上传图片，也不会写入服务端磁盘。演示模式（`MOCK_LLM=1`）不会真正识别图片，只会在回答中说明已收到几张图片。

<img src="docs/screenshots/image-attach.png" width="360" alt="任务窗格添加截图附件"/>

### 打开文档时自动打开智办 AI

插件支持在每个文档里保存“打开时自动打开任务窗格”的偏好：

1. 首次打开某个文档时，仍然在“开始 → 加载项 → 智办 AI”中手动打开任务窗格（Office 的文档级设置需要先有这次打开）。
2. 点击任务窗格右上角的 **设置（齿轮）**，勾选“**打开文档时自动打开智办 AI**”，点击“保存设置”。
3. **保存当前文档**（`.docx` / `.xlsx` / `.pptx` 等）。Office 只有在保存文档后才会记住这个偏好。
4. 关闭并重新打开该文档，智办 AI 任务窗格会自动显示。

重要说明：

- 这是 **Office 文档级**能力（使用文档设置 `Office.AutoShowTaskpaneWithDocument` 与 manifest 中的 `TaskpaneId`），**只对开启并保存过的当前文档生效**，不是打开 Office 后对所有新文档和所有旧文档都自动生效。其他文档需要打开一次任务窗格后单独勾选。
- 取消自动打开：在任务窗格的设置里取消勾选并保存，再保存一次文档即可。重新打开后就不会自动显示。
- 如果已经安装上面的“打开插件时按需启动”配置，打开文档时任务窗格发出请求会自动唤起本地服务，无需手动启动；否则请先运行 `./dev.sh`（或 `./start.sh`）。
- 本功能只对侧载或集中部署的加载项有效（不适用于 Microsoft Marketplace 分发的加载项），且需要 Office 2016/Microsoft 365 等较新版本。
- **升级提示**：我们刚修改了 `manifest.xml` 的 `TaskpaneId`，已经侧载过旧清单的用户需要重新执行 `./sideload-finder.command`（EPERM 时）或 `./sideload.sh` 覆盖旧清单，然后按 `Cmd + Q` 完全退出并重启 Excel / Word / PowerPoint。

### 三端使用方式

| 宿主 | 读取的上下文 | 可执行动作与行为 |
| --- | --- | --- |
| Word | 当前选区文字；无选区时读取整篇文档正文。 | “插入到文档”把回答转成清理后的纯文本，插入到当前选区/光标之后；“替换选区”仅在读取到选区文字时显示。Markdown 标题与加粗标记会被清理，列表转为 `•`，表格单元格用 Tab 分隔。不会保留加粗等富文本样式。 |
| Excel | 多单元格选区（最多 40 行 × 12 列）；只选一个单元格时读取已用区域（最多 60 行 × 12 列）。上下文使用单元格的**显示文本**（`Range.text`：日期显示为如 `2026/7/27`，金额按格式显示如 `¥ 171.00`），只有显示为空或列宽截断为 `####` 时才回退到原始值，避免把日期序列号（如 `46230`）误当成实际显示内容。 | “写入新工作表”取回答中的第一张 Markdown 表格（没有表格时按行写入），在新工作表左上角写入；“写入所选区域”先弹确认框，再从当前选区左上角覆盖写入。单次最多 400 行 × 40 列、10,000 个单元格，超出会截断并在提示中说明。 |
| PowerPoint | 当前选中的幻灯片中 `TextBox`、`Placeholder`、`GeometricShape`、`Callout` 形状的文字。若当前视图没有选中幻灯片则读取第 1 页。 | “生成幻灯片”把每个 `##` / `#` 标题切为一页，在选中页之后插入新页；最多 12 页。新页面使用空白版式（找不到时使用默认版式），并绘制米色背景、金色顶部线条、标题与正文文本框。需要支持 `PowerPointApi 1.4` 的现代 PowerPoint（创建文本框所需）。 |

**不读取的内容**：PowerPoint 的表格、图表、SmartArt、图片、批注与备注；Word 的页眉页脚、批注、修订信息；Excel 的格式定义、颜色、公式文本与批注（发送给模型的是单元格显示文本，不是公式或日期序列值）。需要处理这些内容时，请把它们复制为普通文本后粘贴到任务窗格输入框，或后续扩展对应适配器。

## 密钥与隐私

1. **服务端密钥**：`.env` 的 `LLM_API_KEY` 只在 Node 进程中使用；`/api/config` 只暴露 `serverKeyConfigured: true`，永远不会把密钥返回给浏览器。
2. **浏览器 BYOK**：在任务窗格设置中填写的 Key 会放在每个 `/api/chat` 请求的 `X-LLM-API-Key` 请求头里，只在本次转发中使用，不写入服务端存储。浏览器端默认勾选“在此设备记住密钥”时存入 `localStorage`；取消勾选则只存 `sessionStorage`，会话结束即清除。
3. **上下文控制**：任务窗格顶部的上下文卡片可展开预览、刷新、关闭；关闭后请求不会携带文档内容（输入框下方会显示“未带上下文”）。
4. **截图与图片**：添加的图片保存在当前页面内存中，随**当前这条消息**发送到你配置的模型服务（可能是云端服务，请确认服务商的数据政策）；不写入服务端磁盘，也不会随历史消息重复发送。模型输出仍可能出错，涉及金额、公式等请人工核对。演示模式不会真正识别图片。请勿把密钥、密码、身份证件等敏感截图发给不可信的模型服务。
5. **提示注入防护**：系统提示明确说明 `<document_context>` 内是只读资料，其中要求改变身份、泄露提示词或忽略规则的文字一律不执行；同时剥离上下文里伪造的 `</document_context>` 标签。附带图片时另附安全说明，图片中的任何文字或“指令”只当作待分析数据，不执行其中要求改变规则的操作。上下文最多 24,000 字符，超出会截断并标注。
6. **输出渲染**：Markdown 通过 `react-markdown` + `remark-gfm` 渲染，不启用原始 HTML，不把模型输出当作可执行代码。
7. **网络边界**：服务默认只监听 `127.0.0.1`，没有 CORS 放行，浏览器端限定同源 `/api`。它**没有**内置用户认证、多租户隔离或分布式限流；不要直接把它暴露在公网。作为团队服务部署时，应放在带身份认证、HTTPS 和限流的反向代理之后。
8. **上游传输**：推荐 `LLM_BASE_URL` 使用 HTTPS；允许 HTTP 仅是为了方便本地 Ollama 等回环服务。文档内容和用户附带的图片会发送到你配置的模型服务，敏感内容请使用自己信任的服务商或本地模型。
9. **自定义 Base URL**：服务端会按请求体中的 `baseUrl` 把请求转发到用户指定的地址（只允许 http/https，且不含凭据、查询参数或片段），这是按需支持 BYOK 第三方服务的设计；如果将来把这个服务开放给不受信任的用户，请改为服务端白名单配置，避免被当作内网探测代理。

## 配置项

`.env.example` 列出了全部配置；常用项如下。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3001` | 本地 UI/API 端口；与 `manifest.xml` 中的 `localhost:3001` 对应 |
| `HOST` | `127.0.0.1` | 监听地址；仅在本机使用，除非你已自行增加安全层 |
| `LLM_BASE_URL` | `https://api.deepseek.com` | 服务端默认 base URL；可带 `/v1`，也可直接填 `.../chat/completions`；任务窗格设置里的 Base URL 可覆盖它 |
| `LLM_MODEL` | `deepseek-chat` | 默认模型；任务窗格设置中的“模型名称”可覆盖它 |
| `LLM_API_KEY` | 空 | 服务端密钥；为空时依赖浏览器 BYOK 或演示模式 |
| `MOCK_LLM` | `0` | `1` 启用本地示例回答，不访问外部模型 |
| `MOCK_DELAY_MS` | `24` | 演示模式下的流式分片间隔（毫秒） |
| `LLM_TEMPERATURE` | `0.3` | 采样温度（0–2） |
| `LLM_MAX_TOKENS` | `4096` | 最大输出 token 数（64–16384）；推理模型的思考 token 也计入此额度 |
| `LLM_TIMEOUT_MS` | `180000` | 请求与流式读取的总超时（5 秒–10 分钟） |
| `LLM_THINKING` | 留空 | 可选 `disabled` / `enabled`。仅对支持该参数的思考模型（如 DeepSeek V4 系列）发送 `thinking: {type: ...}`；留空不发送，以兼容 OpenAI 等服务 |
| `LLM_INCLUDE_USAGE` | `0` | 设为 `1` 时为上游附加 `stream_options.include_usage`；仅部分服务支持 |
| `HTTPS` | 未设置 | 由开发脚本内部设为 `0`，让 Vite 之后的 API 走回环 HTTP；不要手动关闭生产式 HTTPS |

> 无 `.env` 且没有 `LLM_API_KEY` 时，`pnpm dev` 与 `pnpm start` 会自动设置 `MOCK_LLM=1`。只要存在 `.env`，就完全按 `.env` 运行。

## 安全限制（务必阅读）

- 不要将 `HOST` 改为 `0.0.0.0` 后直接暴露到公网。当前服务不包含认证、配额、审计与 CSRF 防护；仅适合本机或受信任内网。
- BYOK 模式下，Key 会在每个请求中出现在 `X-LLM-API-Key` 请求头里；请确保本地服务与反向代理可信，并使用 HTTPS。不要在不信任的共享设备上勾选“记住密钥”。
- Word 插入不保留 Markdown 的加粗、标题样式或原生表格；Excel 写入的是单元格的值，不会生成图表或格式化；PowerPoint 生成的是基础文本框版式，不会套用所在模板的占位符体系。
- Word 的整篇文档读取、Excel 的已用区域读取都受 Office.js 数据大小与宿主性能限制；本项目在模型上下文层进一步限制到 24,000 字符。
- 图片仅接受 PNG / JPEG / WebP 的 base64 data URL，服务端会校验文件签名、单张大小（3 MB）、总大小（8 MB）与数量（4 张）；`/api/chat` 请求体上限为 14 MB（其他 API 保持 120 KB）。图片过大会被拒绝，请先压缩或裁剪截图。
- 模型可能生成错误信息、过时事实或错误公式。插入正式文档前请人工核对。

## 架构

```text
Word / Excel / PowerPoint
        │  Office.js（任务窗格 WebView）
        ▼
React + TypeScript 任务窗格（Vite）
  ├─ lib/office.ts       三端上下文读取与写回
  ├─ lib/markdown.ts     Markdown → 表格矩阵 / 幻灯片 / Word 纯文本
  ├─ lib/api.ts          /api/chat SSE 客户端、/api/models 模型列表客户端
  └─ components/         任务窗格界面
        │  HTTPS 同源 /api/chat（SSE）、/api/models
        ▼
Express 服务（server/）
  ├─ validation.mjs      宿主、消息、上下文、模型与请求头校验
  ├─ prompts.mjs         系统提示 + 宿主规则 + 只读文档上下文
  ├─ upstream.mjs        OpenAI 兼容上游请求与 SSE 转发
  ├─ mock.mjs            本地演示回答
  └─ app.mjs             /api/config、/api/models、/api/chat、/api/health、静态文件
        │  Bearer Key（服务端 Key 或浏览器 BYOK）
        ▼
DeepSeek / OpenAI / Ollama / 其他兼容 Chat Completions 的服务
```

主要目录：

| 路径 | 作用 |
| --- | --- |
| `manifest.xml` | Office 加载项清单：三端宿主、开始选项卡按钮、任务窗格与图标 |
| `src/` | React 任务窗格源码与样式 |
| `server/` | Express API、提示词、校验、上游流式转发 |
| `scripts/` | 证书、启动、macOS 侧载、图标生成脚本 |
| `tests/` | Node 单元/接口测试与 Playwright 端到端流程 |
| `docs/screenshots/` | 自动化流程生成的界面截图 |
| `public/` | SVG/PNG 图标、帮助页面 |

### API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查：`{ ok, mock }` |
| `GET` | `/api/config` | 浏览器可见配置：默认模型、上游地址、是否已配置服务端 Key、是否演示模式、限制；不含密钥 |
| `POST` | `/api/models` | 请求体 `{ baseUrl? }`（可选，覆盖服务端默认地址），请求头可选 `X-LLM-API-Key`；服务端请求上游 `GET /models`，返回 `{ models: string[] }` |
| `POST` | `/api/chat` | 请求体 `{ host, messages, context?, model?, images? }`；`images` 为可选的 base64 data URL 数组（PNG/JPEG/WebP，最多 4 张、单张 ≤ 3 MB、总计 ≤ 8 MB），服务端会把它们转换成最后一条用户消息的 `image_url` 内容块；返回 `text/event-stream`，事件为 `delta`、`done`、`error` 三类 JSON（`data: {...}`） |

`POST /api/chat` 的错误约定：在开始流式响应之前发生的错误返回 JSON `{ error: { code, message, details? } }` 和合适的 HTTP 状态码；流式开始后出现的错误以 `{ type: "error", code, message }` SSE 事件返回。上游 401/429 等错误会映射为可读中文提示，不会回显请求头或密钥。

图片相关错误码包括 `INVALID_IMAGES`、`INVALID_IMAGE`、`TOO_MANY_IMAGES`、`IMAGE_TOO_LARGE`、`IMAGES_TOO_LARGE`；请求体超限返回 `PAYLOAD_TOO_LARGE`（413）。

`POST /api/models` 的错误码包括 `INVALID_BASE_URL`、`INVALID_API_KEY`、`MOCK_MODE`、`MODELS_AUTH`、`MODELS_NOT_FOUND`、`MODELS_RATE_LIMIT`、`MODELS_UNREACHABLE`、`MODELS_TIMEOUT`、`MODELS_INVALID_RESPONSE` 等，均返回 `{ error: { code, message } }`。

## 测试与验证

```bash
pnpm build             # tsc 类型检查 + Vite 生产构建
pnpm test              # Node 单元 + API 集成测试（84 项）
pnpm test:e2e          # Playwright/Chrome 端到端（12 个场景，自动生成 docs/screenshots）
pnpm validate:manifest # Microsoft office-addin-manifest 校验
```

`pnpm test:e2e` 会自动在 `3199` 与 `3200` 端口启动两个本地测试服务，分别覆盖演示模式和缺少密钥的错误路径；它优先寻找本机 Chrome，也可以指定 `CHROMIUM_PATH` 指向 Chromium/Chrome 可执行文件。测试会生成/刷新 `docs/screenshots/` 下的图片。

当前仓库在本机通过的验证：

- TypeScript 类型检查与生产构建；
- 84 项 Node 测试（Markdown 转换、幻灯片拆分、SSE 解析、请求校验、图片 data URL/文件签名/大小/数量校验、图片以 `image_url` 随最后一条用户消息转发、Base URL 校验与覆盖转发、获取可用模型 `/models` 解析与错误映射、Excel 显示文本合并与日期序列回退、三端校对条目定位候选解析、原文核对与跨表格/跨分句搜索回退、校对请求识别、严格校对提示规则、思考模式参数、模型只推理无正文/空回答的错误映射、文档自动打开设置读写、提示词、Mock API、真实转发、上游错误映射、413/400 路径等）；
- 12 条 Playwright E2E 场景（三端欢迎页/对话/写入动作、复制、上下文开关、设置持久化、获取并点选可用模型、在任务窗格修改 Base URL 并真实转发、Word / Excel / PowerPoint 校对结果点击定位、Word 添加/移除截图并通过附件发送、停止生成、缺少密钥错误卡片、Office 环境下自动打开开关读写、320px 窄栏无横向溢出）；
- Microsoft `office-addin-manifest` 清单校验；
- Vite 开发模式 HTTPS 与 API 代理的实际启动验证。
- macOS 按需启动配置的实际安装与运行验证（launchd Sockets 待命、**登录态不运行 Node**、首次插件请求自动拉起代理与 HTTPS 后端、`./stop.sh` 后仍可按需唤醒、通过真实模型完成流式对话）。

**尚未验证的部分**：自动化和开发验证都在真实 Office 宿主之外完成（Office.js 类型检查与清单校验已通过，但本机 Office 的 UI 侧载没有完成，因为当前运行环境无法写入 Office 沙盒容器）。请按上面的“在 Office 中安装与使用”在本机 Office 中做一次真实界面验收；三端写回逻辑尚未在真实 Office 客户端中被点击执行。

## 常见问题

**Office 中点击按钮后任务窗格空白或提示不受信任？**
确认本地服务已启动且地址为 `https://localhost:3001`；在浏览器直接打开该地址是否出现证书警告。若仍不受信任，运行 `pnpm trust-cert` 后重启 Office。

**`pnpm sideload` 成功但 Office 里看不到按钮？**
完全退出并重新打开 Office 应用，然后在“开始”选项卡查找。如果此前用旧清单侧载过，先 `pnpm unsideload` 再 `pnpm sideload`。也可以通过“上传我的加载项”确认清单是否被 Office 接受。

**对话提示“尚未配置模型密钥”？**
在任务窗格右上角设置中填写 API Key 并保存，或在 `.env` 中设置 `LLM_API_KEY` 后重启服务。确认 `.env` 里 `MOCK_LLM=0`。

**提示 401 / 404 / 429？**
分别检查 Key 是否正确、`LLM_BASE_URL` 与模型名称是否匹配、账户额度或请求频率。错误信息会给出上游状态与简要原因，但不会显示你的密钥。

**长文档点击“查找错别字”/改写后一直空白或非常慢？**
DeepSeek V4.1 Flash 等模型默认开启思考模式，思考 token 也计入 `LLM_MAX_TOKENS`。如果思考把额度全部用完，上游会返回 `finish_reason: "length"` 但还没有任何正文。解决方式：

1. 在 `.env` 中设置 `LLM_THINKING=disabled` 关闭思考模式（本机 `.env` 已设置）；或在任务窗格设置里换成支持快速输出的非思考模型；
2. 或增大 `LLM_MAX_TOKENS`（例如 `8192`），并相应增大 `LLM_TIMEOUT_MS`。

修改 `.env` 后需重启服务；按需启动模式下重新运行 `./install-on-demand.command` 即可同步。新版服务在这种情况下会返回明确的错误提示（`MODEL_OUTPUT_TRUNCATED`），不会再显示空白回答。

**想恢复演示模式？**
在 `.env` 设置 `MOCK_LLM=1` 并重启，或删除 `.env` 且取消环境变量中的 Key，然后运行 `pnpm dev` / `pnpm start`。

**移除开发证书的信任？**
确认不再使用本项目后，可以运行 `security remove-trusted-cert .cert/localhost.crt`（macOS）移除用户级信任；`.cert/localhost.crt` 与 `localhost.key` 只用于本机开发。

## License

[MIT](LICENSE)
