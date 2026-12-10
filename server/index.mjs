#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');

const APP_URI = 'ui://agy-file-desk/app.html';
const INLINE_URI = 'ui://agy-file-desk/inline.html';
const OFFICE_URI = 'ui://agy-file-desk/office-viewer.html';
const APP_MIME_TYPE = 'text/html;profile=mcp-app';
const SERVER_INFO = { name: 'agy-file-desk', version: '2.0.0' };

function parseArgs(argv) {
  let dataDir = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--data_dir=')) {
      dataDir = arg.slice('--data_dir='.length);
    } else if (arg === '--data_dir' && argv[i + 1]) {
      dataDir = argv[i + 1];
      i += 1;
    }
  }
  return { dataDir };
}

const { dataDir: DATA_DIR } = parseArgs(process.argv.slice(2));
const STATE_FILE = DATA_DIR ? path.join(DATA_DIR, 'state.json') : null;

function loadState() {
  const defaults = {
    pinnedPaths: [],
    lastPath: null,
    showHidden: false,
    folderDoubleClick: 'enter', // 'enter' | 'reveal'
  };
  if (!STATE_FILE) return defaults;
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      return {
        ...defaults,
        ...parsed,
        pinnedPaths: Array.isArray(parsed.pinnedPaths) ? parsed.pinnedPaths : [],
      };
    }
  } catch {
    // Ignore corrupt state file and fall back to defaults.
  }
  return defaults;
}

function saveState(nextState) {
  if (!STATE_FILE) return;
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(nextState, null, 2), 'utf8');
  } catch {
    // Non-fatal if persistence directory is not writable.
  }
}

let appState = loadState();

function expandPath(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') return '';
  let trimmed = inputPath.trim();
  if (trimmed.startsWith('file://')) {
    try {
      trimmed = fileURLToPath(trimmed);
    } catch {
      try {
        trimmed = decodeURIComponent(trimmed.slice('file://'.length));
      } catch {
        trimmed = trimmed.slice('file://'.length);
      }
    }
  }
  const home = os.homedir();
  if (trimmed === '~') return home;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(home, trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

function getAppDataDir() {
  return process.env.ANTIGRAVITY_APP_DATA_DIR || path.join(os.homedir(), '.gemini', 'antigravity');
}

function getBrainDir() {
  return path.join(getAppDataDir(), 'brain');
}

function safeFileUri(targetPath) {
  try {
    return pathToFileURL(path.resolve(targetPath)).href;
  } catch {
    return null;
  }
}

function pathExists(targetPath) {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

function isDirectoryPath(targetPath) {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

function getQuickRoots() {
  const home = os.homedir();
  const roots = [];
  const seen = new Set();

  const pushRoot = (label, rawPath, category, badge) => {
    if (!rawPath) return;
    const resolved = expandPath(rawPath);
    if (seen.has(resolved) || !isDirectoryPath(resolved)) return;
    seen.add(resolved);
    roots.push({ label, path: resolved, category, badge: badge || null });
  };

  const cwd = process.cwd();
  const isUsefulCwd =
    cwd &&
    cwd !== path.parse(cwd).root &&
    cwd !== PLUGIN_ROOT &&
    cwd !== home;

  if (isUsefulCwd) {
    pushRoot(path.basename(cwd) || '当前工作区', cwd, 'workspace', '工作区');
  }

  const convId = process.env.ANTIGRAVITY_CONVERSATION_ID;
  if (convId) {
    pushRoot('当前会话产物', path.join(getBrainDir(), convId), 'artifacts', '产物');
  }

  pushRoot('反重力产出目录 (brain)', getBrainDir(), 'artifacts', '产物');

  const projectsDir = path.join(home, 'Projects');
  if (isDirectoryPath(projectsDir)) {
    pushRoot('Projects', projectsDir, 'workspace', '目录');
    try {
      const projEntries = fs
        .readdirSync(projectsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
        .map((d) => {
          const full = path.join(projectsDir, d.name);
          let mtimeMs = 0;
          try {
            mtimeMs = fs.statSync(full).mtimeMs;
          } catch {
            mtimeMs = 0;
          }
          return { name: d.name, full, mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, 6);

      for (const proj of projEntries) {
        pushRoot(proj.name, proj.full, 'recent-project', '项目');
      }
    } catch {
      // Ignore unreadable Projects directory.
    }
  }

  for (const p of appState.pinnedPaths) {
    pushRoot(path.basename(p) || p, p, 'pinned', '收藏');
  }

  pushRoot('桌面 (Desktop)', path.join(home, 'Desktop'), 'system');
  pushRoot('下载 (Downloads)', path.join(home, 'Downloads'), 'system');
  pushRoot('文稿 (Documents)', path.join(home, 'Documents'), 'system');
  pushRoot('主目录 (~)', home, 'system');

  return roots;
}

function resolveDefaultPath(requestedPath) {
  if (requestedPath) {
    const resolved = expandPath(requestedPath);
    if (isDirectoryPath(resolved)) return resolved;
    if (pathExists(resolved)) return path.dirname(resolved);
  }
  if (appState.lastPath && isDirectoryPath(appState.lastPath)) {
    return appState.lastPath;
  }
  const cwd = process.cwd();
  if (cwd && cwd !== path.parse(cwd).root && cwd !== PLUGIN_ROOT) {
    return cwd;
  }
  const brain = getBrainDir();
  if (isDirectoryPath(brain)) return brain;
  return os.homedir();
}

function buildBreadcrumbs(dirPath) {
  const parts = [];
  let current = path.resolve(dirPath);
  while (true) {
    const parent = path.dirname(current);
    const name = path.basename(current) || current;
    parts.unshift({ name, path: current });
    if (parent === current) break;
    current = parent;
  }
  return parts;
}

function readDirectoryEntries(dirPath, options = {}) {
  const {
    showHidden = false,
    sortBy = 'name',
    sortDir = 'asc',
    query = '',
    limit = 800,
  } = options;

  const resolvedDir = path.resolve(dirPath);
  const dirents = fs.readdirSync(resolvedDir, { withFileTypes: true });
  const normalizedQuery = query.trim().toLowerCase();
  const entries = [];

  for (const dirent of dirents) {
    if (!showHidden && dirent.name.startsWith('.')) {
      continue;
    }
    if (normalizedQuery && !dirent.name.toLowerCase().includes(normalizedQuery)) {
      continue;
    }

    const fullPath = path.join(resolvedDir, dirent.name);
    let isDirectory = dirent.isDirectory();
    let isSymlink = dirent.isSymbolicLink();
    let size = 0;
    let mtimeMs = 0;

    try {
      const lstat = fs.lstatSync(fullPath);
      size = lstat.size;
      mtimeMs = lstat.mtimeMs;
      if (isSymlink) {
        try {
          const targetStat = fs.statSync(fullPath);
          isDirectory = targetStat.isDirectory();
          if (!isDirectory) size = targetStat.size;
        } catch {
          // Broken symlink stays non-directory.
        }
      }
    } catch {
      // Unreadable entry; keep minimal info.
    }

    const ext = isDirectory ? '' : path.extname(dirent.name).toLowerCase();
    entries.push({
      name: dirent.name,
      path: fullPath,
      fileUri: safeFileUri(fullPath),
      isDirectory,
      isSymlink,
      size,
      mtimeMs,
      ext,
    });
  }

  const direction = sortDir === 'desc' ? -1 : 1;
  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    if (sortBy === 'mtime') {
      if (a.mtimeMs !== b.mtimeMs) return (a.mtimeMs - b.mtimeMs) * direction;
    } else if (sortBy === 'size') {
      if (a.size !== b.size) return (a.size - b.size) * direction;
    } else if (sortBy === 'ext') {
      const extCmp = a.ext.localeCompare(b.ext);
      if (extCmp !== 0) return extCmp * direction;
    }
    return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' }) * direction;
  });

  const totalCount = entries.length;
  const truncated = totalCount > limit;
  const sliced = truncated ? entries.slice(0, limit) : entries;
  const parentPath = path.dirname(resolvedDir) !== resolvedDir ? path.dirname(resolvedDir) : null;

  return {
    currentPath: resolvedDir,
    parentPath,
    breadcrumbs: buildBreadcrumbs(resolvedDir),
    entries: sliced,
    totalCount,
    truncated,
  };
}

function collectRecentArtifacts({ includeInternal = false, query = '', limit = 150 } = {}) {
  const brainDir = getBrainDir();
  if (!isDirectoryPath(brainDir)) {
    return { brainDir, items: [], totalConversations: 0 };
  }

  const normalizedQuery = query.trim().toLowerCase();
  const convDirs = fs
    .readdirSync(brainDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => {
      const full = path.join(brainDir, d.name);
      let mtimeMs = 0;
      try {
        mtimeMs = fs.statSync(full).mtimeMs;
      } catch {
        mtimeMs = 0;
      }
      return { id: d.name, full, mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, 20);

  const items = [];

  const walk = (dir, convId, convRoot, depth) => {
    if (depth > 3) return;
    let children;
    try {
      children = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of children) {
      if (!includeInternal && entry.name.startsWith('.')) continue;
      if (!includeInternal && entry.name.endsWith('.resolved') && entry.name.includes('.metadata.json')) continue;
      if (!includeInternal && entry.name.endsWith('.metadata.json')) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, convId, convRoot, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;

      const rel = path.relative(convRoot, fullPath);
      if (normalizedQuery) {
        const hay = `${entry.name} ${rel} ${convId}`.toLowerCase();
        if (!hay.includes(normalizedQuery)) continue;
      }

      try {
        const stat = fs.statSync(fullPath);
        items.push({
          name: entry.name,
          path: fullPath,
          fileUri: safeFileUri(fullPath),
          relativePath: rel,
          conversationId: convId,
          isCurrentConversation: convId === process.env.ANTIGRAVITY_CONVERSATION_ID,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          ext: path.extname(entry.name).toLowerCase(),
        });
      } catch {
        // Ignore unreadable file.
      }
    }
  };

  for (const conv of convDirs) {
    walk(conv.full, conv.id, conv.full, 0);
  }

  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return {
    brainDir,
    totalConversations: convDirs.length,
    items: items.slice(0, limit),
  };
}

function readAppHtml() {
  const htmlPath = process.env.AGY_FILE_DESK_APP_HTML || path.join(PLUGIN_ROOT, 'dist', 'app.html');
  return fs.readFileSync(htmlPath, 'utf8');
}

function readInlineHtml() {
  const htmlPath = process.env.AGY_FILE_DESK_INLINE_HTML || path.join(PLUGIN_ROOT, 'dist', 'inline.html');
  return fs.readFileSync(htmlPath, 'utf8');
}

function readOfficeHtml() {
  const htmlPath = process.env.AGY_FILE_DESK_OFFICE_HTML || path.join(PLUGIN_ROOT, 'dist', 'office-viewer.html');
  return fs.readFileSync(htmlPath, 'utf8');
}

function buildInlineItems(args = {}) {
  const rawPaths = Array.isArray(args.paths) ? args.paths.filter((p) => typeof p === 'string' && p.trim()) : [];
  if (rawPaths.length > 0) {
    const items = [];
    for (const raw of rawPaths.slice(0, 50)) {
      const resolved = expandPath(raw);
      if (!resolved) continue;
      let exists = false;
      let isDirectory = false;
      let isSymlink = false;
      let size = 0;
      let mtimeMs = 0;
      try {
        const lstat = fs.lstatSync(resolved);
        exists = true;
        isSymlink = lstat.isSymbolicLink();
        size = lstat.size;
        mtimeMs = lstat.mtimeMs;
        isDirectory = lstat.isDirectory();
        if (isSymlink) {
          try {
            const st = fs.statSync(resolved);
            isDirectory = st.isDirectory();
            if (!isDirectory) size = st.size;
          } catch {
            // Broken symlink
          }
        }
      } catch {
        exists = false;
      }
      items.push({
        name: path.basename(resolved) || resolved,
        path: resolved,
        fileUri: safeFileUri(resolved),
        parentDir: path.dirname(resolved),
        exists,
        isDirectory,
        isSymlink,
        size,
        mtimeMs,
        ext: isDirectory ? '' : path.extname(resolved).toLowerCase(),
      });
    }
    return {
      title: args.title || '产出文件列表',
      sourceDir: items[0]?.parentDir || null,
      items,
    };
  }

  if (args.directory) {
    const targetDir = resolveDefaultPath(args.directory);
    const listing = readDirectoryEntries(targetDir, {
      showHidden: appState.showHidden,
      sortBy: 'mtime',
      sortDir: 'desc',
      limit: 30,
    });
    return {
      title: args.title || `目录：${path.basename(listing.currentPath) || listing.currentPath}`,
      sourceDir: listing.currentPath,
      items: listing.entries.map((e) => ({
        ...e,
        parentDir: listing.currentPath,
        exists: true,
      })),
    };
  }

  const recent = collectRecentArtifacts({ limit: 15 });
  return {
    title: args.title || '最近 Antigravity 产出文件',
    sourceDir: recent.brainDir,
    items: recent.items.map((item) => ({
      name: item.name,
      path: item.path,
      fileUri: item.fileUri || safeFileUri(item.path),
      parentDir: path.dirname(item.path),
      exists: true,
      isDirectory: false,
      isSymlink: false,
      size: item.size,
      mtimeMs: item.mtimeMs,
      ext: item.ext,
      subLabel: item.relativePath,
    })),
  };
}

const TOOLS = [
  {
    name: 'open_finder_browser',
    title: 'AGY 文件工作台',
    description:
      '打开 AGY 文件工作台浏览器面板（侧边栏或全局视图），浏览当前工作区与反重力产出目录，支持左键右侧预览（含 Word/Excel/PPT）与右键打开/定位/另存为。',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: '可选：初始浏览的目录或文件路径',
        },
        mode: {
          type: 'string',
          enum: ['directory', 'artifacts'],
          description: '可选：初始视图模式（directory 目录浏览，artifacts 最近反重力产出）',
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'AGY 文件工作台' },
          { type: 'global', title: 'AGY 文件工作台' },
        ],
      },
    },
  },
  {
    name: 'show_files_inline',
    title: '消息内嵌文件卡片',
    description:
      '直接在对话消息列表内渲染可交互的文件列表卡片，用户在聊天中点击或双击任意文件即可弹出 Windows 资源管理器（explorer /select）或 macOS 访达（open -R）并高亮选中该文件。',
    inputSchema: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: '要在消息卡片中展示的文件或目录绝对路径列表',
        },
        directory: {
          type: 'string',
          description: '可选：未传 paths 时列出指定目录下的文件',
        },
        title: {
          type: 'string',
          description: '可选：卡片标题，例如“已生成文件”',
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: INLINE_URI,
      },
    },
  },
  {
    name: 'list_directory',
    title: '列出目录内容',
    description: '列出指定目录下的文件与子文件夹，供 Finder 浏览器面板使用。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        showHidden: { type: 'boolean' },
        sortBy: { type: 'string', enum: ['name', 'mtime', 'size', 'ext'] },
        sortDir: { type: 'string', enum: ['asc', 'desc'] },
        query: { type: 'string' },
      },
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'get_recent_artifacts',
    title: '获取最近反重力产出',
    description: '扫描 ~/.gemini/antigravity/brain 下的最近产出文件列表。',
    inputSchema: {
      type: 'object',
      properties: {
        includeInternal: { type: 'boolean' },
        query: { type: 'string' },
      },
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'reveal_in_finder',
    title: '在文件夹中定位显示',
    description: '调用 Windows 资源管理器（explorer /select）或 macOS 访达（open -R）打开所在文件夹并高亮选中指定文件或目录。',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: '要在访达中定位显示的文件或目录绝对路径',
        },
      },
      required: ['path'],
    },
    _meta: {
      ui: {
        visibility: ['model', 'app'],
      },
    },
  },
  {
    name: 'open_in_system',
    title: '用系统默认程序打开',
    description: '调用系统默认应用程序打开文件或直接打开目录窗口（支持 Windows 与 macOS）。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
      },
      required: ['path'],
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'update_browser_prefs',
    title: '保存面板偏好',
    description: '保存收藏路径、隐藏文件显示开关与双击文件夹行为。',
    inputSchema: {
      type: 'object',
      properties: {
        pinPath: { type: 'string' },
        unpinPath: { type: 'string' },
        showHidden: { type: 'boolean' },
        folderDoubleClick: { type: 'string', enum: ['enter', 'reveal'] },
      },
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'preview_office_file',
    title: 'Office 文档预览',
    description: '在右侧面板中直接预览 Word (.docx)、Excel (.xlsx/.xls/.xlsm/.xlsb)、PowerPoint (.pptx) 文档。',
    inputSchema: {
      type: 'object',
      properties: {
        file: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            resourceUri: { type: 'string' },
          },
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: OFFICE_URI,
        visibility: ['app'],
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'file',
            title: 'Office 预览',
            extensions: ['.docx', '.xlsx', '.xls', '.xlsm', '.xlsb', '.pptx', '.doc', '.ppt'],
          },
        ],
      },
    },
  },
  {
    name: 'save_file_as',
    title: '另存为',
    description: '弹出系统“另存为”对话框并将目标文件复制到用户选择的位置。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
      },
      required: ['path'],
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'copy_path',
    title: '复制路径',
    description: '将文件或目录的完整绝对路径写入系统剪贴板。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
      },
      required: ['path'],
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'copy_file_content',
    title: '复制文件内容',
    description: '读取文件内容（支持文本/代码/docx/xlsx/pptx/图片/其他文件）并写入系统剪贴板。',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
      },
      required: ['path'],
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
];

async function revealPathInOS(targetPath) {
  if (process.platform === 'darwin') {
    await execFileAsync('open', ['-R', targetPath]);
    return;
  }
  if (process.platform === 'win32') {
    const sanitized = path.resolve(targetPath.replace(/"/g, ''));
    const isDriveRoot = path.parse(sanitized).root.toLowerCase() === sanitized.toLowerCase();
    const explorerArg = isDriveRoot ? `"${sanitized}"` : `/select,"${sanitized}"`;
    const explorerExe = process.env.SystemRoot
      ? path.join(process.env.SystemRoot, 'explorer.exe')
      : 'explorer.exe';
    await new Promise((resolve, reject) => {
      const child = spawn(explorerExe, [explorerArg], {
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true,
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
    return;
  }
  throw new Error(`当前系统 (${process.platform}) 暂不支持定位显示文件。`);
}

async function openPathInOS(targetPath) {
  if (process.platform === 'darwin') {
    await execFileAsync('open', [targetPath]);
    return;
  }
  if (process.platform === 'win32') {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:FINDER_TARGET_PATH'],
      {
        env: { ...process.env, FINDER_TARGET_PATH: targetPath },
        windowsHide: true,
      }
    );
    return;
  }
  await execFileAsync('xdg-open', [targetPath]);
}

function decodeXmlEntities(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function readZipEntries(buf) {
  const entries = new Map();
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return entries;
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;
  const cdEnd = Math.min(buf.length, cdOffset + cdSize);
  while (pos + 46 <= cdEnd) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;
    if (localHeaderOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;
    const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = Math.min(buf.length, dataStart + compSize);
    const raw = buf.subarray(dataStart, dataEnd);
    try {
      if (method === 0) entries.set(name, raw);
      else if (method === 8) entries.set(name, zlib.inflateRawSync(raw));
    } catch {
      // Ignore corrupt entry
    }
  }
  return entries;
}

function extractOfficePlainText(filePath, ext) {
  const buf = fs.readFileSync(filePath);
  const entries = readZipEntries(buf);
  if (ext === '.docx') {
    const docBuf = entries.get('word/document.xml');
    if (!docBuf) return null;
    const xml = docBuf.toString('utf8');
    const paras = [];
    for (const m of xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
      const texts = [];
      for (const t of m[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)) {
        texts.push(decodeXmlEntities(t[1]));
      }
      const line = texts.join('');
      if (line.trim()) paras.push(line);
    }
    return paras.join('\n');
  }
  if (ext === '.xlsx' || ext === '.xlsm') {
    const shared = [];
    const ssBuf = entries.get('xl/sharedStrings.xml');
    if (ssBuf) {
      const ssXml = ssBuf.toString('utf8');
      for (const si of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
        const parts = [];
        for (const t of si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
          parts.push(decodeXmlEntities(t[1]));
        }
        shared.push(parts.join(''));
      }
    }
    const sheetNames = Array.from(entries.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const sections = [];
    for (let idx = 0; idx < sheetNames.length; idx += 1) {
      const sxml = entries.get(sheetNames[idx]).toString('utf8');
      const rows = [];
      for (const r of sxml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [];
        for (const c of r[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
          const attrs = c[1];
          const body = c[2];
          const tMatch = attrs.match(/\bt="([^"]+)"/);
          const cellType = tMatch ? tMatch[1] : '';
          if (cellType === 'inlineStr') {
            const parts = Array.from(body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)).map((x) => decodeXmlEntities(x[1]));
            cells.push(parts.join(''));
          } else {
            const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
            if (!vMatch) cells.push('');
            else if (cellType === 's') cells.push(shared[Number(vMatch[1])] ?? '');
            else cells.push(decodeXmlEntities(vMatch[1]));
          }
        }
        if (cells.some((x) => x !== '')) rows.push(cells.join('\t'));
      }
      if (rows.length > 0) {
        sections.push(sheetNames.length > 1 ? `[Sheet ${idx + 1}]\n${rows.join('\n')}` : rows.join('\n'));
      }
    }
    return sections.join('\n\n');
  }
  if (ext === '.pptx') {
    const slideKeys = Array.from(entries.keys())
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const slides = [];
    for (let idx = 0; idx < slideKeys.length; idx += 1) {
      const sxml = entries.get(slideKeys[idx]).toString('utf8');
      const lines = [];
      for (const p of sxml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
        const texts = Array.from(p[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)).map((x) => decodeXmlEntities(x[1]));
        const line = texts.join('');
        if (line.trim()) lines.push(line);
      }
      if (lines.length > 0) {
        slides.push(`--- 第 ${idx + 1} 页 ---\n${lines.join('\n')}`);
      }
    }
    return slides.join('\n\n');
  }
  return null;
}

function setClipboardTextOS(text) {
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      const child = spawn(
        'powershell.exe',
        [
          '-STA',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '[Console]::InputEncoding = [System.Text.Encoding]::UTF8; $t = [Console]::In.ReadToEnd(); Set-Clipboard -Value $t',
        ],
        { windowsHide: true }
      );
      let stderr = '';
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.once('error', reject);
      child.once('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `Set-Clipboard exited with code ${code}`));
      });
      child.stdin.end(Buffer.from(String(text), 'utf8'));
      return;
    }
    if (process.platform === 'darwin') {
      const child = spawn('pbcopy');
      child.once('error', reject);
      child.once('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`pbcopy exited with code ${code}`));
      });
      child.stdin.end(Buffer.from(String(text), 'utf8'));
      return;
    }
    reject(new Error(`当前系统 (${process.platform}) 暂不支持后端写入剪贴板`));
  });
}

async function setClipboardBinaryOS(targetPath, isImage) {
  if (process.platform !== 'win32') {
    throw new Error('当前系统仅支持复制文本文件内容');
  }
  const script = isImage
    ? `
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      $img = [System.Drawing.Image]::FromFile($env:FINDER_TARGET_PATH)
      try {
        [System.Windows.Forms.Clipboard]::SetImage($img)
      } finally {
        $img.Dispose()
      }
    `
    : `
      Add-Type -AssemblyName System.Windows.Forms
      $col = New-Object System.Collections.Specialized.StringCollection
      [void]$col.Add($env:FINDER_TARGET_PATH)
      [System.Windows.Forms.Clipboard]::SetFileDropList($col)
    `;
  await execFileAsync(
    'powershell.exe',
    ['-STA', '-NoProfile', '-NonInteractive', '-Command', script],
    {
      env: { ...process.env, FINDER_TARGET_PATH: targetPath },
      windowsHide: true,
    }
  );
}

async function saveFileAsOS(srcPath) {
  const fileName = path.basename(srcPath);
  const ext = path.extname(srcPath).replace(/^\./, '');
  const initDir = path.dirname(srcPath);

  if (process.platform === 'win32') {
    const filter = ext ? `${ext.toUpperCase()} 文件 (*.${ext})|*.${ext}|所有文件 (*.*)|*.*` : '所有文件 (*.*)|*.*';
    const psScript = `
      [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
      Add-Type -AssemblyName System.Windows.Forms
      $owner = New-Object System.Windows.Forms.Form
      $owner.TopMost = $true
      $owner.StartPosition = 'Manual'
      $owner.Location = New-Object System.Drawing.Point(-32000, -32000)
      $owner.Size = New-Object System.Drawing.Size(1, 1)
      $owner.ShowInTaskbar = $false
      $dlg = New-Object System.Windows.Forms.SaveFileDialog
      $dlg.Title = '另存为'
      $dlg.InitialDirectory = $env:FINDER_INIT_DIR
      $dlg.FileName = $env:FINDER_FILE_NAME
      $dlg.Filter = $env:FINDER_FILTER
      $dlg.OverwritePrompt = $true
      try {
        $owner.Show()
        $owner.Activate()
        $res = $dlg.ShowDialog($owner)
        if ($res -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.FileName) {
          Write-Output $dlg.FileName
        }
      } finally {
        $dlg.Dispose()
        $owner.Dispose()
      }
    `;
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-STA', '-NoProfile', '-NonInteractive', '-Command', psScript],
      {
        env: {
          ...process.env,
          FINDER_INIT_DIR: initDir,
          FINDER_FILE_NAME: fileName,
          FINDER_FILTER: filter,
        },
        windowsHide: true,
        timeout: 180000,
      }
    );
    const destPath = stdout.trim();
    if (!destPath) {
      return { saved: false, cancelled: true };
    }
    if (path.resolve(destPath).toLowerCase() !== path.resolve(srcPath).toLowerCase()) {
      fs.copyFileSync(srcPath, destPath);
    }
    return { saved: true, destPath };
  }

  if (process.platform === 'darwin') {
    const { stdout } = await execFileAsync('osascript', [
      '-e',
      `POSIX path of (choose file name with prompt "另存为" default name "${fileName.replace(/"/g, '\\"')}")`,
    ]);
    const destPath = stdout.trim();
    if (!destPath) return { saved: false, cancelled: true };
    if (path.resolve(destPath) !== path.resolve(srcPath)) {
      fs.copyFileSync(srcPath, destPath);
    }
    return { saved: true, destPath };
  }

  throw new Error(`当前系统 (${process.platform}) 暂不支持另存为对话框。`);
}

async function handleToolCall(name, args = {}) {
  if (name === 'preview_office_file') {
    const file = args && args.file ? args.file : null;
    return {
      content: [
        {
          type: 'text',
          text: `正在右侧面板预览 Office 文档：${file?.name || ''}`,
        },
      ],
      structuredContent: { file },
    };
  }

  if (name === 'show_files_inline') {
    const inlineData = buildInlineItems(args);
    return {
      content: [
        {
          type: 'text',
          text: `已在消息中展示 ${inlineData.items.length} 个文件（${inlineData.title}），双击任意文件即可在访达中定位显示。`,
        },
      ],
      structuredContent: inlineData,
    };
  }

  if (name === 'open_finder_browser') {
    const mode = args.mode === 'artifacts' ? 'artifacts' : 'directory';
    const targetPath = resolveDefaultPath(args.path);
    const listing = readDirectoryEntries(targetPath, {
      showHidden: appState.showHidden,
      limit: 300,
    });
    const artifacts = mode === 'artifacts' ? collectRecentArtifacts() : null;
    const roots = getQuickRoots();

    if (args.path && isDirectoryPath(targetPath)) {
      appState.lastPath = targetPath;
      saveState(appState);
    }

    return {
      content: [
        {
          type: 'text',
          text: `已打开 Finder 浏览器，当前目录：${listing.currentPath}（共 ${listing.totalCount} 项）。在面板中双击任意文件即可在访达中弹出并定位。`,
        },
      ],
      structuredContent: {
        mode,
        listing,
        artifacts,
        roots,
        prefs: {
          showHidden: appState.showHidden,
          folderDoubleClick: appState.folderDoubleClick,
          pinnedPaths: appState.pinnedPaths,
        },
        highlightPath: args.path && !isDirectoryPath(expandPath(args.path)) ? expandPath(args.path) : null,
      },
    };
  }

  if (name === 'list_directory') {
    const targetPath = resolveDefaultPath(args.path);
    const showHidden = typeof args.showHidden === 'boolean' ? args.showHidden : appState.showHidden;
    const listing = readDirectoryEntries(targetPath, {
      showHidden,
      sortBy: args.sortBy || 'name',
      sortDir: args.sortDir || 'asc',
      query: args.query || '',
      limit: 800,
    });
    appState.lastPath = listing.currentPath;
    saveState(appState);

    return {
      content: [{ type: 'text', text: `${listing.currentPath} (${listing.totalCount})` }],
      structuredContent: {
        listing,
        roots: getQuickRoots(),
        prefs: {
          showHidden: appState.showHidden,
          folderDoubleClick: appState.folderDoubleClick,
          pinnedPaths: appState.pinnedPaths,
        },
      },
    };
  }

  if (name === 'get_recent_artifacts') {
    const artifacts = collectRecentArtifacts({
      includeInternal: Boolean(args.includeInternal),
      query: args.query || '',
    });
    return {
      content: [{ type: 'text', text: `共找到 ${artifacts.items.length} 个最近产出文件。` }],
      structuredContent: {
        artifacts,
        roots: getQuickRoots(),
      },
    };
  }

  if (name === 'reveal_in_finder') {
    const targetPath = expandPath(args.path);
    if (!targetPath || !pathExists(targetPath)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `文件或目录不存在：${args.path || '(空路径)'}` }],
      };
    }
    await revealPathInOS(targetPath);
    return {
      content: [{ type: 'text', text: `已在文件管理器中定位显示：${targetPath}` }],
      structuredContent: { ok: true, path: targetPath, action: 'reveal' },
    };
  }

  if (name === 'open_in_system') {
    const targetPath = expandPath(args.path);
    if (!targetPath || !pathExists(targetPath)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `文件或目录不存在：${args.path || '(空路径)'}` }],
      };
    }
    await openPathInOS(targetPath);
    return {
      content: [{ type: 'text', text: `已用系统默认方式打开：${targetPath}` }],
      structuredContent: { ok: true, path: targetPath, action: 'open' },
    };
  }

  if (name === 'save_file_as') {
    const targetPath = expandPath(args.path);
    if (!targetPath || !pathExists(targetPath) || isDirectoryPath(targetPath)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `目标文件不存在或为目录：${args.path || '(空路径)'}` }],
      };
    }
    const res = await saveFileAsOS(targetPath);
    if (res.cancelled) {
      return {
        content: [{ type: 'text', text: '已取消另存为' }],
        structuredContent: { ok: true, cancelled: true },
      };
    }
    return {
      content: [{ type: 'text', text: `已另存为：${res.destPath}` }],
      structuredContent: { ok: true, cancelled: false, destPath: res.destPath },
    };
  }

  if (name === 'copy_path') {
    const targetPath = expandPath(args.path);
    if (!targetPath) {
      return {
        isError: true,
        content: [{ type: 'text', text: '路径为空' }],
      };
    }
    await setClipboardTextOS(targetPath);
    return {
      content: [{ type: 'text', text: `已复制路径：${targetPath}` }],
      structuredContent: { ok: true, path: targetPath },
    };
  }

  if (name === 'copy_file_content') {
    const targetPath = expandPath(args.path);
    if (!targetPath || !pathExists(targetPath) || isDirectoryPath(targetPath)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `目标文件不存在或为目录：${args.path || '(空路径)'}` }],
      };
    }
    const stat = fs.statSync(targetPath);
    if (stat.size > 15 * 1024 * 1024) {
      return {
        isError: true,
        content: [{ type: 'text', text: '文件超过 15 MB，暂不支持直接复制全部内容到剪贴板' }],
      };
    }
    const ext = path.extname(targetPath).toLowerCase();
    const imageExts = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.gif']);
    if (imageExts.has(ext)) {
      await setClipboardBinaryOS(targetPath, true);
      return {
        content: [{ type: 'text', text: `已将图片复制到剪贴板：${path.basename(targetPath)}` }],
        structuredContent: { ok: true, mode: 'image' },
      };
    }
    if (ext === '.docx' || ext === '.xlsx' || ext === '.xlsm' || ext === '.pptx') {
      const extracted = extractOfficePlainText(targetPath, ext);
      if (extracted && extracted.trim()) {
        await setClipboardTextOS(extracted);
        return {
          content: [{ type: 'text', text: `已复制文档文本内容（${extracted.length} 字符）` }],
          structuredContent: { ok: true, mode: 'office-text', chars: extracted.length },
        };
      }
      await setClipboardBinaryOS(targetPath, false);
      return {
        content: [{ type: 'text', text: `已复制文件对象到剪贴板：${path.basename(targetPath)}` }],
        structuredContent: { ok: true, mode: 'file-drop' },
      };
    }
    const rawBuf = fs.readFileSync(targetPath);
    const sample = rawBuf.subarray(0, Math.min(rawBuf.length, 4096));
    let hasNull = false;
    for (let i = 0; i < sample.length; i += 1) {
      if (sample[i] === 0) {
        hasNull = true;
        break;
      }
    }
    if (hasNull) {
      await setClipboardBinaryOS(targetPath, false);
      return {
        content: [{ type: 'text', text: `已复制文件对象到剪贴板（可直接 Ctrl+V 粘贴）：${path.basename(targetPath)}` }],
        structuredContent: { ok: true, mode: 'file-drop' },
      };
    }
    const textContent = rawBuf.toString('utf8');
    await setClipboardTextOS(textContent);
    return {
      content: [{ type: 'text', text: `已复制文件内容（${textContent.length} 字符）` }],
      structuredContent: { ok: true, mode: 'text', chars: textContent.length },
    };
  }

  if (name === 'update_browser_prefs') {
    if (typeof args.showHidden === 'boolean') {
      appState.showHidden = args.showHidden;
    }
    if (args.folderDoubleClick === 'enter' || args.folderDoubleClick === 'reveal') {
      appState.folderDoubleClick = args.folderDoubleClick;
    }
    if (args.pinPath) {
      const resolved = expandPath(args.pinPath);
      if (isDirectoryPath(resolved) && !appState.pinnedPaths.includes(resolved)) {
        appState.pinnedPaths = [...appState.pinnedPaths, resolved];
      }
    }
    if (args.unpinPath) {
      const resolved = expandPath(args.unpinPath);
      appState.pinnedPaths = appState.pinnedPaths.filter((p) => p !== resolved);
    }
    saveState(appState);
    return {
      content: [{ type: 'text', text: '偏好已保存' }],
      structuredContent: {
        prefs: {
          showHidden: appState.showHidden,
          folderDoubleClick: appState.folderDoubleClick,
          pinnedPaths: appState.pinnedPaths,
        },
        roots: getQuickRoots(),
      },
    };
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `未知工具：${name}` }],
  };
}

function sendResponse(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

function sendError(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  // Notifications have no id and expect no response.
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      const protocolVersion = params?.protocolVersion || '2025-03-26';
      sendResponse(id, {
        protocolVersion,
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: SERVER_INFO,
      });
      return;
    }

    if (method === 'ping') {
      sendResponse(id, {});
      return;
    }

    if (method === 'tools/list') {
      sendResponse(id, { tools: TOOLS });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const result = await handleToolCall(toolName, toolArgs);
      sendResponse(id, result);
      return;
    }

    if (method === 'resources/list') {
      sendResponse(id, {
        resources: [
          {
            uri: APP_URI,
            name: 'Finder 浏览器界面',
            description: 'Antigravity 侧边栏文件浏览器，双击文件调用 macOS 访达定位显示',
            mimeType: APP_MIME_TYPE,
          },
          {
            uri: INLINE_URI,
            name: '消息内嵌文件卡片',
            description: '在对话消息流中直接展示文件列表，支持左键右侧预览、右键打开或定位所在文件夹',
            mimeType: APP_MIME_TYPE,
          },
          {
            uri: OFFICE_URI,
            name: 'Office 文档右侧预览器',
            description: '在右侧面板渲染 Word (.docx)、Excel (.xlsx/.xls)、PowerPoint (.pptx) 文档',
            mimeType: APP_MIME_TYPE,
          },
        ],
      });
      return;
    }

    if (method === 'resources/read') {
      const uri = params?.uri;
      if (uri !== APP_URI && uri !== INLINE_URI && uri !== OFFICE_URI) {
        sendError(id, -32602, `Resource not found: ${uri}`);
        return;
      }
      const isInline = uri === INLINE_URI;
      const html = isInline ? readInlineHtml() : uri === OFFICE_URI ? readOfficeHtml() : readAppHtml();
      sendResponse(id, {
        contents: [
          {
            uri,
            mimeType: APP_MIME_TYPE,
            text: html,
            _meta: {
              ui: {
                prefersBorder: isInline,
              },
            },
          },
        ],
      });
      return;
    }

    sendError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    if (method === 'tools/call') {
      sendResponse(id, {
        isError: true,
        content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
      });
      return;
    }
    sendError(id, -32603, err instanceof Error ? err.message : String(err));
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    process.stderr.write(`Invalid JSON-RPC input: ${err}\n`);
    return;
  }
  handleMessage(parsed);
});
