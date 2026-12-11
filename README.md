# AGY 文件预览工作台 / AGY File Desk (`agy-file-desk`)

<p align="center">
  <a href="#中文说明">中文说明</a> · <a href="#english">English</a>
</p>

> 面向 **Google Antigravity** 的跨平台 **MCP App** 文件预览与桌面联动插件：支持对话消息流文件卡片、**Word / Excel / PowerPoint 右侧面板原生预览（含缩放与 Excel 宽表横向滚轴）**、以及**类 Codex 左键预览 + 完整右键菜单与子菜单**（Windows & macOS）。
>
> A cross-platform **MCP App** plugin for **Google Antigravity**: interactive inline file cards in chat, **native right-side preview for Word / Excel / PowerPoint (with zoom & Excel wide-sheet horizontal scrolling)**, and a **Codex-style left-click preview + full right-click context menu & submenu** on Windows & macOS.

---

<a id="中文说明"></a>
## 中文说明

### 一、原始出处与致谢（Origin & Credits）

本项目基于开源项目 **[jinxingtaire/finder-explorer](https://github.com/jinxingtaire/finder-explorer)**（`v1.1.0`，MIT License）进行深度二次开发与跨平台功能增强，并保留原作者版权归属声明。

原版 `finder-explorer` 奠定了零依赖 Node.js MCP Server、消息流内嵌文件卡片（`show_files_inline`）与侧边栏文件浏览器（`open_finder_browser`）的基础架构，但最初仅针对 **macOS**（依赖 `bash` 与 `open -R` 唤起访达），且不支持 Office 文档右侧预览与右键操作菜单。

---

### 二、相比原版新增与改进的功能

#### 1. 全面适配 Windows + macOS 跨平台运行
* **摆脱 `bash` 依赖**：`mcp_config.json` 改由 `node` 直接启动 `server/index.mjs`，Windows 开箱即用（同时兼容 macOS / Linux）。
* **Windows 资源管理器与默认应用原生联动**：
  * 定位选中文件：`%SystemRoot%\explorer.exe /select,"<path>"`（支持盘符根目录、中文路径与空格路径）；
  * 系统默认程序打开：PowerShell `Start-Process -FilePath`（macOS 保留 `open` / `open -R` 分支）。
* **路径与 URI 兼容修复**：修复 Windows `file:///` URI（`fileURLToPath` / `pathToFileURL`）、盘符根面包屑与反斜杠文件名截取。

#### 2. 新增 Word / Excel / PowerPoint 右侧面板原生直接预览
通过 Antigravity 官方 MCP Apps **`file` Entrypoint**（`preview_office_file` + 自包含单文件 `dist/office-viewer.html`）接管 Office 扩展名，左键点击对话或卡片中的 Office 文件即可直接在右侧面板显示：
* **Word (`.docx`)**：完整渲染标题、正文排版、表格、列表与内嵌图片，支持正文关键词高亮搜索。
* **Excel (`.xlsx` / `.xls` / `.xlsm` / `.xlsb`)**：
  * 多工作表底部标签切换、合并单元格、数字对齐、单元格搜索与大表分批加载；
  * 自动扫描全量有效单元格范围（最高支持 500 列宽表），解决宽表超过 7 列被裁切的问题；
  * **独立横向 + 纵向双滚轴**，表头吸顶、行号吸左冻结。
* **PowerPoint (`.pptx`)**：还原幻灯片相对布局、背景色、文字样式、图片、表格与演讲者备注，支持**连续滚动**与**单页翻页（`←` / `→`）**切换。
* **顶部独立缩放工具栏（绝不遮挡正文）**：
  * 内置 **`−` / 百分比 / `+` / `适合窗口`** 按钮（`25% ~ 250%`，支持 `Ctrl + 滚轮`、`Ctrl + +/-/0`）；
  * Excel 与 PPT 点击 **`适合窗口`** 会自动按面板可用宽高计算最佳缩放比例，尽可能完整展示全部页面信息。
* *(注：旧版 Office 97-2003 二进制 `.doc` / `.ppt` 会在右侧给出友好提示，可通过右键“打开方式 › Default app”调用本地 Office/WPS 打开。)*

#### 3. 新增紧凑文件胶囊条 + 类 Codex 左键预览与完整右键菜单（全部为真实后端功能）
在消息流内嵌文件卡片（`dist/inline.html`）和侧边栏文件浏览器（`dist/app.html`）中提供一致体验：
* **默认紧凑胶囊条（支持一键展开列表）**：传入文件路径时默认渲染为单行紧凑蓝色文件胶囊条（仅占约 1 行高度），支持一键在“胶囊视图 / 完整列表”间切换；后端自动去重并过滤 `http/https` 网页链接与本地不存在的路径。
* **左键单击文件**：通过 Antigravity 扩展协议 `com.google.antigravity/toggle-aux-pane` 直接在对话右侧面板打开预览（普通文件走内置预览器，Office 文件自动走本插件预览器）。
* **右键单击文件**：弹出带悬停深色高亮反馈的完整菜单及 **`打开方式 › Default app / File Explorer`** 子菜单，支持点击卡片内外任意空白处、滚动或按 `Esc` 自动收起：

| 菜单项 | 真实后端能力 |
| :--- | :--- |
| **打开文件** | 在 Antigravity 右侧面板打开预览 |
| **在File Explorer中打开** | 弹出 Windows 资源管理器 / macOS 访达并高亮选中该文件 |
| **打开方式 › Default app** | 调用系统默认关联程序（Word / Excel / PPT / WPS 等）直接打开 |
| **打开方式 › File Explorer** | 在文件管理器中打开所在文件夹并选中该文件 |
| **另存为...** | 新增 `save_file_as` 工具：弹出 Windows 原生置顶 `SaveFileDialog`（macOS 为 `osascript`）并真实复制保存文件 |
| **复制路径** | 新增 `copy_path` 工具：由后端直接写入系统剪贴板（UTF-8 中文无乱码，不受 iframe 剪贴板权限限制） |
| **复制文件内容** | 新增 `copy_file_content` 工具：纯文本/代码复制原文；**`.docx`/`.xlsx`/`.pptx` 自动提取正文/表格/幻灯片文本**写入剪贴板；图片复制图像对象；其他二进制复制文件对象（可直接 `Ctrl+V` 粘贴） |
| **在资源管理器中打开** | 弹出资源管理器并高亮选中该文件 |

#### 4. 低 Token 消耗优化（v2.1.0）
* **所有界面交互 0 Token**：Office 右侧预览、缩放、横向滚动、右键菜单（打开/另存为/复制路径与内容/资源管理器定位）以及侧边栏文件浏览器均纯本地运行，不经过大模型。
* **按需懒加载 + 极简 Schema**：仅保留 `show_files_inline` 为精简 `"eager": true`，其余工具默认懒加载（8 个 UI 专用后端工具设为 `visibility: ["app"]`，对模型完全隐藏）；工具返回历史文本压缩为极简状态（如 `OK (3)`）。
* **低频精准触发规则**：全局 `rules/AGENTS.md` 压缩至 ~220 字符，仅在生成最终交付文档（`.docx`/`.xlsx`/`.pptx`/`.pdf`/报告）或用户明确要求时出卡，常规问答与代码读写不触发多余往返，每轮常驻开销降低 72% 以上。

---

### 三、安装方法（中文）

#### 前置要求
* **Antigravity App**（支持 MCP Apps）
* **Node.js**（建议 v18+；若未单独安装，Antigravity 在 `"command": "node"` 下也会自动使用内置 Node 运行时）

#### Windows（PowerShell 一键安装）
```powershell
git clone https://github.com/beepbeepcoding/agy-file-desk.git "$env:USERPROFILE\.gemini\config\plugins\agy-file-desk"
```

#### macOS（Terminal 一键安装）
```bash
git clone https://github.com/beepbeepcoding/agy-file-desk.git ~/.gemini/config/plugins/agy-file-desk
```

安装完成后，Antigravity 会自动发现并加载 `agy-file-desk`（新建一个对话窗口即可直接生效，也可在 **Customizations → Installed** 页面管理开关或重启 MCP 服务）。

---

### 四、隐私与安全说明
* **完全本地运行**：后端 MCP Server 仅使用 Node.js 内置模块并通过本地 `stdio` 通信，**无任何网络请求、无遥测数据上传、无后台驻留守护进程**。
* **单文件离线渲染**：`office-viewer.html` 将解析引擎打包为本地自包含 HTML，在 Antigravity 隔离沙箱 iframe 内离线解析，不向任何外部服务器上传文档内容。

---

<a id="english"></a>
## English

### 1. Origin & Credits

This project is an enhanced cross-platform derivative of **[jinxingtaire/finder-explorer](https://github.com/jinxingtaire/finder-explorer)** (`v1.1.0`, MIT License), with full attribution preserved in [`LICENSE`](LICENSE).

The original `finder-explorer` established a zero-dependency Node.js MCP Server with inline chat file cards (`show_files_inline`) and a sidebar file browser (`open_finder_browser`), originally targeting **macOS** only (`bash` + Finder `open -R`) without Office right-side preview or context menus.

---

### 2. What's New & Enhanced vs. Original

#### 1. Full Cross-Platform Support (Windows + macOS)
* **No `bash` required**: `mcp_config.json` launches `server/index.mjs` directly via `node`, working out of the box on Windows as well as macOS and Linux.
* **Native Windows Explorer & Default App integration**:
  * Reveal & highlight files via `%SystemRoot%\explorer.exe /select,"<path>"` (handles drive roots, spaces, and CJK paths cleanly);
  * Open with default app via PowerShell `Start-Process -FilePath` (macOS preserves `open` and `open -R`).
* **Windows path & URI fixes**: Proper `file:///` URI conversion via `fileURLToPath` / `pathToFileURL`, Windows drive root breadcrumbs, and backslash filename handling.

#### 2. Native Right-Side Preview for Word, Excel & PowerPoint
Registers Antigravity's official MCP Apps **`file` entrypoint** (`preview_office_file` + self-contained `dist/office-viewer.html`) so clicking Office files in chat or file cards opens them directly in Antigravity's right side panel:
* **Word (`.docx`)**: Renders headings, body text, tables, lists, and embedded images with inline keyword search highlighting.
* **Excel (`.xlsx` / `.xls` / `.xlsm` / `.xlsb`)**:
  * Multi-sheet bottom tabs, merged cells, numeric alignment, cell search, and progressive loading for large workbooks;
  * Full-range cell scanning (up to 500 columns) so wide sheets with >7 columns are never clipped;
  * **Dedicated horizontal + vertical scrollbars** with sticky column letters and row numbers.
* **PowerPoint (`.pptx`)**: Renders positioned text boxes, slide backgrounds, images, tables, and speaker notes with **continuous scroll** and **single-slide flip (`←` / `→`)** modes.
* **Non-overlapping top zoom bar**:
  * Dedicated toolbar above the viewport with **`−` / `%` / `+` / `Fit to Window (适合窗口)`** (`25% – 250%`, plus `Ctrl + Wheel`, `Ctrl + +/-`, `Ctrl + 0`);
  * Smart **Fit to Window** calculates the ideal zoom ratio for Excel wide tables and PPT slides without covering document content.
* *(Note: Legacy Office 97–2003 binary `.doc` / `.ppt` files display a clear guidance message and can be opened directly in local Office/WPS via `Open With › Default app`.)*

#### 3. Compact Inline Pill Bar + Codex-Style Left-Click Preview & Full Right-Click Menu (100% Real Backend Actions)
Available in both the inline chat file card (`dist/inline.html`) and sidebar/global browser (`dist/app.html`):
* **Compact Pill Bar by default (toggleable to full list)**: Renders mentioned local files as a sleek single-row pill strip with a 1-click toggle between compact pills and detailed list view; automatically deduplicates and filters out `http/https` web URLs and non-existent paths.
* **Left-click any file**: Opens directly in Antigravity's right side panel via `com.google.antigravity/toggle-aux-pane` (built-in viewer for code/Markdown/PDF/images, and this plugin's Office viewer for `.docx`/`.xlsx`/`.pptx`).
* **Right-click any file**: Opens a hover-highlighted context menu with an **`Open With (打开方式) › Default app / File Explorer`** submenu; automatically dismisses on clicking blank space (inside or outside the iframe), scrolling, or pressing `Esc`:

| Menu Item | Real Backend Implementation |
| :--- | :--- |
| **Open File (`打开文件`)** | Opens preview in Antigravity's right side panel |
| **Open in File Explorer (`在File Explorer中打开`)** | Reveals and selects the file in Windows Explorer / macOS Finder |
| **Open With › Default app (`打开方式 › Default app`)** | Launches the OS default app (Word / Excel / PowerPoint / WPS / etc.) |
| **Open With › File Explorer (`打开方式 › File Explorer`)** | Reveals and selects the file in File Explorer / Finder |
| **Save As... (`另存为...`)** | New `save_file_as` tool: opens a native topmost Windows `SaveFileDialog` (or macOS `osascript` dialog) and copies the file to the chosen path |
| **Copy Path (`复制路径`)** | New `copy_path` tool: writes the UTF-8 full path directly to the OS clipboard (immune to iframe clipboard restrictions) |
| **Copy File Content (`复制文件内容`)** | New `copy_file_content` tool: copies UTF-8 text for code/text files; **extracts readable text/tables/slides from `.docx` / `.xlsx` / `.pptx`**; copies image bitmaps for images; copies file drop-lists for other binaries (`Ctrl+V` ready) |
| **Reveal in Explorer (`在资源管理器中打开`)** | Opens Windows Explorer / macOS Finder and highlights the file |

#### 4. Low-Token Optimization (`v2.1.0`)
* **0 Tokens for all UI interactions**: Office side-pane preview, zoom, wide-sheet horizontal scrolling, all right-click menu actions (Open, Save As, Copy Path/Content, Reveal in Explorer), and the sidebar browser run 100% locally without invoking the LLM.
* **Minimal Eager + Lazy Loading**: Only `show_files_inline` uses a compact `"eager": true` schema; `open_finder_browser` and `reveal_in_finder` use lazy loading, and all 8 UI-only backend tools stay hidden via `visibility: ["app"]`; tool response text stored in history is minimized (e.g. `OK (3)`).
* **Deliverables-only Global Rule**: Compact `rules/AGENTS.md` (~220 chars) triggers cards only for final deliverables (`.docx`/`.xlsx`/`.pptx`/`.pdf`/reports) or explicit user requests — eliminating extra LLM round-trips during routine Q&A and coding while cutting per-turn fixed prompt overhead by >72%.

---

### 3. Directory Structure

```text
agy-file-desk/
├── plugin.json                              # Plugin manifest (name, description, logo, starter prompts)
├── mcp_config.json                          # Cross-platform Node.js MCP config (with eager loading)
├── server/
│   └── index.mjs                            # Zero-runtime-dependency Node.js MCP Server (11 tools + 3 UI resources)
├── dist/
│   ├── inline.html                          # Inline chat file card (left-click preview + Codex-style context menu)
│   ├── app.html                             # Sidebar / full-page file browser
│   └── office-viewer.html                   # Self-contained offline Office side-pane viewer (docx/xlsx/pptx)
├── rules/
│   └── AGENTS.md                            # Built-in global rule: auto-render file cards for deliverables
├── examples/.agents/rules/
│   └── agy-file-desk-card.md                # Optional workspace-level rule template
├── assets/logo.svg                          # Plugin icon
└── LICENSE                                  # MIT License (preserving original author copyright)
```

---

### 4. Installation

#### Requirements
* **Antigravity App** (with MCP Apps support)
* **Node.js** (v18+ recommended; Antigravity also falls back to its bundled Node runtime when `"command": "node"`)

#### Windows (PowerShell)
```powershell
git clone https://github.com/beepbeepcoding/agy-file-desk.git "$env:USERPROFILE\.gemini\config\plugins\agy-file-desk"
```

#### macOS (Terminal)
```bash
git clone https://github.com/beepbeepcoding/agy-file-desk.git ~/.gemini/config/plugins/agy-file-desk
```

Antigravity automatically discovers `agy-file-desk`. Start a new conversation (or inspect **Customizations → Installed**) to use it immediately.

---

### 5. Privacy & Security
* **100% Local Execution**: The MCP server uses only built-in Node.js modules over local `stdio` — **no outbound network calls, no telemetry, and no persistent background daemons**.
* **Offline Document Rendering**: `office-viewer.html` bundles all parsers into a single local HTML file rendered inside Antigravity's sandboxed iframe; your documents never leave your machine.

---

### 6. License

Released under the [MIT License](LICENSE), retaining copyright attribution to the original upstream project [jinxingtaire/finder-explorer](https://github.com/jinxingtaire/finder-explorer).
