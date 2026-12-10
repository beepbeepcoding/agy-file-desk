# AGY 文件预览工作台 (`agy-file-desk`)

一个面向 **Google Antigravity** 的跨平台 **MCP App** 文件预览与桌面联动插件：让你在对话消息流与侧边栏中实现**左键右侧直接预览（完整支持 Word / Excel / PPT）**、**类 Codex 完整右键菜单与子菜单**，以及一键联动 Windows 资源管理器 / macOS 访达。

---

## 一、原始出处与致谢（Origin & Credits）

本项目基于开源项目 **[jinxingtaire/finder-explorer](https://github.com/jinxingtaire/finder-explorer)**（`v1.1.0`，MIT License）进行深度二次开发与跨平台功能重构。

原版 `finder-explorer` 奠定了零依赖 Node.js MCP Server、消息流内嵌文件卡片（`show_files_inline`）与侧边栏文件浏览器（`open_finder_browser`）的基础架构，但最初仅针对 **macOS**（依赖 `bash` 与 `open -R` 唤起访达）且不支持 Office 文档右侧预览及右键操作菜单。

---

## 二、相比原版新增与增强的功能

### 1. 全面适配 Windows + macOS 跨平台运行
* **摆脱 `bash` 依赖**：`mcp_config.json` 改由 `node` 直接启动 `server/index.mjs`，Windows 开箱即用（同时兼容 macOS/Linux）。
* **Windows 资源管理器与默认应用原生联动**：
  * 定位选中文件：`%SystemRoot%\explorer.exe /select,"<path>"`（支持盘符根目录、中文路径与空格路径）；
  * 系统默认程序打开：PowerShell `Start-Process -FilePath`（macOS 保留 `open` / `open -R` 分支）。
* **路径与 URI 兼容修复**：修复 Windows `file:///` URI（`fileURLToPath` / `pathToFileURL`）、盘符根面包屑与反斜杠文件名截取。

### 2. 新增 Word / Excel / PowerPoint 右侧面板原生直接预览
通过 Antigravity 官方 MCP Apps **`file` Entrypoint**（`preview_office_file` + 自包含单文件 `dist/office-viewer.html`）接管 Office 扩展名，点击对话或卡片中的 Office 文件即可直接在软件右侧面板显示（无需离开 Antigravity）：
* **Word (`.docx`)**：完整渲染标题、正文排版、表格、列表与内嵌图片，支持正文关键词高亮搜索。
* **Excel (`.xlsx` / `.xls` / `.xlsm` / `.xlsb`)**：
  * 多工作表底部标签切换、合并单元格、数字对齐、单元格搜索与大表分批加载；
  * 自动扫描全量有效单元格范围（支持最高 500 列宽表），解决宽表超过 7 列被裁切的问题；
  * **独立横向 + 纵向双滚轴**，表头吸顶、行号吸左冻结。
* **PowerPoint (`.pptx`)**：还原幻灯片相对布局、背景色、文字样式、图片、表格与演讲者备注，支持**连续滚动**与**单页翻页（`←` / `→`）**切换。
* **顶部独立缩放工具栏（绝不遮挡正文）**：
  * 内置 **`−` / 百分比 / `+` / `适合窗口`** 按钮（`25% ~ 250%`，支持 `Ctrl + 滚轮`、`Ctrl + +/-/0`）；
  * Excel 与 PPT 点击 **`适合窗口`** 会自动按面板可用宽高计算最佳缩放比例，尽可能一屏完整展示全部内容。
* *(注：旧版 Office 97-2003 二进制 `.doc` / `.ppt` 会在右侧给出友好提示，可通过右键菜单“打开方式 › Default app”调用本地 Office/WPS 打开。)*

### 3. 新增类 Codex 左键预览 + 完整右键菜单与子菜单（100% 真实后端功能）
在消息流内嵌文件卡片（`dist/inline.html`）和侧边栏文件浏览器（`dist/app.html`）中提供统一交互：
* **左键单击文件**：通过 Antigravity 扩展协议 `com.google.antigravity/toggle-aux-pane` 直接在对话右侧面板打开预览（普通文件走内置预览器，Office 文件自动走本插件预览器）。
* **右键单击文件**：弹出带悬停深色高亮反馈的完整菜单及二级子菜单，支持点击卡片内外任意空白处、滚动或按 `Esc` 自动关闭：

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

### 4. MCP 工具即时预加载（Eager Loading）
* 在 `mcp_config.json` 中为 `show_files_inline`、`open_finder_browser`、`reveal_in_finder` 开启 `"eager": true`，安装启用后在新会话中立即可直接调用。

---

## 三、目录结构

```text
agy-file-desk/
├── plugin.json                              # 插件清单（名称、描述、图标、推荐提示词）
├── mcp_config.json                          # 跨平台 Node.js MCP 配置（含 Eager 预加载）
├── server/
│   └── index.mjs                            # 零外部运行依赖 Node.js MCP Server（11 个工具 + 3 个 UI 资源）
├── dist/
│   ├── inline.html                          # 对话消息流内嵌文件卡片（左键预览 + 类 Codex 右键菜单）
│   ├── app.html                             # 侧边栏/全局文件浏览器面板
│   └── office-viewer.html                   # 自包含单文件 Office 右侧预览器（docx/xlsx/pptx）
├── rules/
│   └── AGENTS.md                            # 插件内置全局规则：产出或查询文件时自动出卡
├── examples/.agents/rules/
│   └── agy-file-desk-card.md                # 可选的工作区项目级规则模板
├── assets/logo.svg                          # 插件图标
└── LICENSE                                  # MIT License（保留原作者版权声明）
```

---

## 四、安装方法

### 前置要求
* **Antigravity App**（支持 MCP Apps）
* **Node.js**（建议 v18+；若未单独安装，Antigravity 在 `"command": "node"` 下也会自动使用内置 Node 运行时）

### Windows（PowerShell 一键安装）

```powershell
git clone https://github.com/beepbeepcoding/agy-file-desk.git "$env:USERPROFILE\.gemini\config\plugins\agy-file-desk"
```

### macOS（Terminal 一键安装）

```bash
git clone https://github.com/beepbeepcoding/agy-file-desk.git ~/.gemini/config/plugins/agy-file-desk
```

安装完成后，Antigravity 会自动发现并加载 `agy-file-desk`（新建一个对话窗口即可直接生效，也可在 **Customizations → Installed** 页面管理开关或重启 MCP 服务）。

---

## 五、隐私与安全说明
* **完全本地运行**：后端 MCP Server 仅使用 Node.js 内置模块并通过本地 `stdio` 通信，**无任何网络请求、无遥测数据上传、无后台驻留守护进程**。
* **单文件离线渲染**：`office-viewer.html` 将解析引擎打包为本地自包含 HTML，在 Antigravity 隔离沙箱 iframe 内离线解析，不向任何外部服务器上传文档内容。

---

## 六、License

基于 [MIT License](LICENSE) 开源，保留原始项目 [jinxingtaire/finder-explorer](https://github.com/jinxingtaire/finder-explorer) 的版权归属声明。
