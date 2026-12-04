// 主进程：只做窗口 / 托盘 / 快捷键 / IPC 的业务编排；拾取、存储各自独立。

const path = require('path');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  screen,
  clipboard,
  shell,
  dialog,
  nativeImage,
} = require('electron');

const C = require('../shared/constants');
const store = require('./store');
const taskUtils = require('./tasks');
const grabber = require('./grabber');
const { fetchPageTitle, fetchFavicon, destroyTitleWindows } = require('./pageTitle');

// 必须在 ready 之前指定 userData，保证数据落在 %APPDATA%\winfolder。
app.setPath('userData', path.join(app.getPath('appData'), 'winfolder'));
app.setAppUserModelId(C.APP_ID);
// 避免窗口被判定为“不可见”后停止绘制，拖动边框时出现黑条。
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
// frameless 窗口在 Windows 上 resize 时 DWM 可能短暂显示黑边。
app.commandLine.appendSwitch('enable-transparent-visuals');

const RENDERER_DIR = path.join(__dirname, '../renderer');
const PRELOAD = path.join(__dirname, '../preload/preload.js');
const OVERLAY_PRELOAD = path.join(__dirname, '../preload/overlayPreload.js');
const ICON_ICO = path.join(__dirname, '../../assets/icon.ico');
const TRAY_PNG = path.join(__dirname, '../../assets/tray.png');

// —— 全局状态（集中声明，方便排查）——
let mainWindow = null;
let tray = null;
let overlayWins = [];
let pickState = null; // { resolve, timer }：当前框选流程的 Promise 与超时句柄
let clipboardTimer = null;
let lastClipboardUrl = ''; // 上一次处理过的剪贴板 URL，用于去重
let boundsTimer = null; // 窗口位置/尺寸写盘防抖
let isQuitting = false;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sendToRenderer(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, payload);
}

function toast(message) {
  sendToRenderer(C.IPC.EVT_TOAST, message);
}

function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showMain();
  }
}

function quitApp() {
  isQuitting = true;
  app.quit();
}

// —— 窗口 ——

// 校验保存的位置是否还在某个显示器可视区内；否则归位到主屏右上角（距右 24、距上 40）。
function computeWindowBounds(settings) {
  const width = Math.max(280, Math.round(Number(settings.width) || 340));
  const height = Math.max(380, Math.round(Number(settings.height) || 600));
  const x = Number(settings.x);
  const y = Number(settings.y);
  const hasPosition =
    settings.x !== null &&
    settings.x !== undefined &&
    settings.y !== null &&
    settings.y !== undefined;
  const valid =
    hasPosition &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    screen.getAllDisplays().some((display) => {
      const area = display.workArea;
      const overlapX = Math.max(0, Math.min(x + width, area.x + area.width) - Math.max(x, area.x));
      const overlapY = Math.max(0, Math.min(y + height, area.y + area.height) - Math.max(y, area.y));
      return overlapX >= 120 && overlapY >= 80;
    });

  if (valid) return { x, y, width, height };

  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: area.x + area.width - width - 24,
    y: area.y + 40,
    width,
    height,
  };
}

function createMainWindow() {
  const state = store.getState();
  const bounds = computeWindowBounds(state.settings);

  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 280,
    minHeight: 380,
    resizable: true,
    frame: false,
    hasShadow: false,
    roundedCorners: false,
    backgroundColor: '#F2F2F7',
    title: C.WINDOW_TITLE,
    icon: ICON_ICO,
    maximizable: false,
    fullscreenable: false,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.setBackgroundColor('#F2F2F7');
  mainWindow.setAlwaysOnTop(!!state.settings.alwaysOnTop, 'floating');
  mainWindow.loadFile(path.join(RENDERER_DIR, 'index.html'));

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('move', scheduleBoundsSave);
  mainWindow.on('resize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setBackgroundColor('#F2F2F7');
    scheduleBoundsSave();
  });
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function scheduleBoundsSave() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const state = store.getState();
    const bounds = mainWindow.getBounds();
    state.settings.x = bounds.x;
    state.settings.y = bounds.y;
    state.settings.width = bounds.width;
    state.settings.height = bounds.height;
    store.save();
  }, 400);
}

// —— 托盘 / 快捷键 ——

function createTray() {
  let image = nativeImage.createFromPath(TRAY_PNG);
  if (image.isEmpty()) image = nativeImage.createFromPath(ICON_ICO);
  tray = new Tray(image);
  tray.setToolTip(C.PRODUCT_NAME);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示 / 隐藏', click: toggleMain },
      { label: '拾取窗口', click: () => pickAndAdd() },
      { type: 'separator' },
      { label: '退出', click: quitApp },
    ])
  );
  tray.on('click', toggleMain);
}

function registerShortcuts() {
  const pickOk = globalShortcut.register(C.HOTKEYS.PICK, () => pickAndAdd());
  const toggleOk = globalShortcut.register(C.HOTKEYS.TOGGLE, toggleMain);
  if (!pickOk || !toggleOk) {
    console.warn('[winfolder] 部分全局快捷键被其他程序占用');
  }
}

// —— 框选拾取 ——

// 混合 DPI / 竖屏环境下 display.bounds 可能仍是横屏尺寸，按 rotation 纠正。
function overlayBounds(display) {
  const { x, y, width, height } = display.bounds;
  const rotated = display.rotation === 90 || display.rotation === 270;
  if (rotated && width > height) {
    return { x, y, width: height, height: width };
  }
  return { x, y, width, height };
}

function createOverlays() {
  const cursor = screen.getCursorScreenPoint();

  try {
    // 逐屏创建遮罩：单个窗口覆盖所有显示器联合边界会在多屏 / 高 DPI 下被裁掉。
    for (const display of screen.getAllDisplays()) {
      const area = overlayBounds(display);
      const win = new BrowserWindow({
        x: area.x,
        y: area.y,
        width: area.width,
        height: area.height,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hasShadow: false,
        show: false,
        webPreferences: {
          preload: OVERLAY_PRELOAD,
          contextIsolation: true,
          nodeIntegration: false,
          devTools: false,
          sandbox: false,
        },
      });

      win.setAlwaysOnTop(true, 'screen-saver');
      win.setMenuBarVisibility(false);
      overlayWins.push(win);
      win.loadFile(path.join(RENDERER_DIR, 'overlay.html'));

      win.once('ready-to-show', () => {
        if (!pickState) {
          try {
            win.destroy();
          } catch (err) {
            // 已销毁
          }
          return;
        }
        // 构造窗口时可能按主屏缩放计算尺寸；显示前后各重设一次，保证铺满目标屏幕。
        win.setBounds(area);
        win.showInactive();
        win.setAlwaysOnTop(true, 'screen-saver');
        setTimeout(() => {
          if (pickState && !win.isDestroyed()) win.setBounds(area);
        }, 40);

        const inside =
          cursor.x >= area.x &&
          cursor.x < area.x + area.width &&
          cursor.y >= area.y &&
          cursor.y < area.y + area.height;
        if (inside) win.focus();
      });

      win.webContents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') {
          event.preventDefault();
          finishPick(null);
        }
      });
    }
  } catch (err) {
    toast('无法创建拾取遮罩');
    finishPick(null);
  }
}

function closeOverlays() {
  for (const win of overlayWins) {
    try {
      win.hide();
      win.destroy();
    } catch (err) {
      // 忽略已销毁的窗口
    }
  }
  overlayWins = [];
}

function beginPick() {
  if (pickState) return Promise.resolve(null);

  return new Promise((resolve) => {
    if (mainWindow) mainWindow.hide();
    pickState = {
      resolve,
      timer: setTimeout(() => finishPick(null), 20000),
    };
    // 等主窗口真正消失后再铺遮罩，避免遮罩闪一下自己。
    setTimeout(() => {
      if (pickState) createOverlays();
    }, 220);
  });
}

async function finishPick(payload) {
  const active = pickState;
  if (!active) return;
  pickState = null;
  clearTimeout(active.timer);
  closeOverlays();

  let info = null;
  if (payload) {
    // 遮罩销毁后稍等，再读鼠标下的窗口，否则会命中遮罩自身。
    await delay(160);
    info = await grabber.windowAtCursor();
  }
  active.resolve(info);
  showMain();
}

async function pickAndAdd() {
  const info = await beginPick();
  if (!info) {
    toast('已取消拾取');
    return null;
  }
  if (!info.ok) {
    toast('未识别到窗口');
    return null;
  }

  const task = addTask({
    title: info.title || info.app || '',
    app: info.app || info.proc || '',
    proc: info.proc || '',
    pid: info.pid || 0,
    exePath: info.exePath || '',
    // 拾取浏览器窗口时顺带写入当前标签页地址，窗口关掉后唤醒还能打开链接。
    url: info.url || '',
    iconData: info.iconData || '',
    icon: '🪟',
  });
  sendToRenderer(C.IPC.EVT_APP_CAPTURED, task);
  toast(`已拾取：${task.title}`);
  return task;
}

// —— 任务操作（编排层，具体纯函数在 tasks.js） ——

// 拖动撤回栈：每次 moveTask 成功前快照全量 {id, parentId, order}，Ctrl+Z 弹出恢复。
const moveUndoStack = [];
const MOVE_UNDO_LIMIT = 50;

function snapshotOrders(state) {
  return state.tasks.map((task) => ({ id: task.id, parentId: task.parentId, order: task.order }));
}

function applyOrderSnapshot(state, snapshot) {
  const byId = new Map(snapshot.map((item) => [item.id, item]));
  for (const task of state.tasks) {
    const snap = byId.get(task.id);
    if (!snap) continue;
    task.parentId = snap.parentId;
    task.order = snap.order;
  }
}

function addTask(partial) {
  const state = store.getState();
  const task = taskUtils.createTask(partial || {}, state.tasks);
  state.tasks.push(task);
  store.save();
  sendToRenderer(C.IPC.EVT_TASK_ADDED, task);
  return task;
}

function updateTask(id, patch) {
  const state = store.getState();
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return null;

  const clean = taskUtils.pickPatch(patch);
  Object.assign(task, clean);

  if ('url' in clean) {
    task.url = taskUtils.normalizeUrl(clean.url) || '';
    task.domain = task.url ? taskUtils.domainOf(task.url) : '';
  }
  task.title = taskUtils.deriveTitle(task);
  task.updatedAt = Date.now();
  store.save();
  return task;
}

function deleteTask(id) {
  const state = store.getState();
  const removed = taskUtils.collectSubtreeIds(state.tasks, id);
  const removedSet = new Set(removed);
  state.tasks = state.tasks.filter((task) => !removedSet.has(task.id));
  store.save();
  return removed;
}

function toggleTask(id, done) {
  const state = store.getState();
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return null;
  task.done = !!done;
  task.updatedAt = Date.now();
  store.save();
  return task;
}

function moveTask(payload) {
  const state = store.getState();
  const { id, targetId, position } = payload || {};
  const task = state.tasks.find((item) => item.id === id);
  const target = state.tasks.find((item) => item.id === targetId);
  if (!task || !target || id === targetId) return state.tasks;

  // 防环：目标不能是拖拽任务自身或其后代。
  if (taskUtils.isInSubtree(state.tasks, id, targetId)) return state.tasks;

  moveUndoStack.push(snapshotOrders(state));
  if (moveUndoStack.length > MOVE_UNDO_LIMIT) moveUndoStack.shift();

  if (position === 'child') {
    task.parentId = target.id;
    task.order = taskUtils.nextOrder(state.tasks, target.id);
  } else {
    const parentId = target.parentId || null;
    task.parentId = parentId;
    const siblings = state.tasks
      .filter((item) => item.id !== task.id && (item.parentId || null) === parentId)
      .sort(taskUtils.byOrder);
    let index = siblings.findIndex((item) => item.id === target.id);
    if (index < 0) index = siblings.length;
    siblings.splice(index, 0, task);
    siblings.forEach((item, i) => {
      item.order = i;
    });
  }

  task.updatedAt = Date.now();
  store.save();
  return state.tasks;
}

// 链接导入：每行一个链接，去重后创建根级任务，后台补全标题与图标。
function importLinks(text) {
  const state = store.getState();
  const existing = new Set(
    state.tasks.map((task) => String(task.url || '').trim().toLowerCase()).filter(Boolean)
  );
  let added = 0;
  let skipped = 0;

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const url = taskUtils.normalizeUrl(line);
    if (!url) {
      skipped += 1;
      continue;
    }
    const key = url.toLowerCase();
    if (existing.has(key)) {
      skipped += 1;
      continue;
    }
    existing.add(key);
    state.tasks.push(taskUtils.createTask({ url, icon: '🌐' }, state.tasks));
    added += 1;
  }

  if (added) {
    store.save();
    // 标题和 favicon 异步补全，完成后通过 EVT_TASK_ADDED 更新卡片。
    setTimeout(refreshUrlTitles, 60);
    setTimeout(refreshFavicons, 120);
  }
  return { added, skipped, tasks: state.tasks };
}

// 导入链接后，把标题仍是网址 / 域名的任务补成网页标题，最多处理 20 条。
function refreshUrlTitles() {
  const state = store.getState();
  const candidates = state.tasks
    .filter((task) => {
      if (!task.url || !/^https?:/i.test(task.url)) return false;
      return !task.title || task.title === task.url || task.title === task.domain;
    })
    .slice(0, 20);
  if (!candidates.length) return;

  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const task = candidates[cursor];
      cursor += 1;
      const originalTitle = task.title;
      const title = await fetchPageTitle(task.url);
      if (!title) continue;
      const current = store.getState().tasks.find((item) => item.id === task.id);
      if (!current || current.title !== originalTitle || title === current.title) continue;
      current.title = title;
      current.updatedAt = Date.now();
      store.save();
      sendToRenderer(C.IPC.EVT_TASK_ADDED, current);
    }
  }

  Promise.all(Array.from({ length: Math.min(3, candidates.length) }, worker));
}

// —— 网站图标 ——

async function attachFavicon(task) {
  if (!task || !task.url || !/^https?:/i.test(task.url)) return;
  if (task.faviconFetched) return;
  task.faviconFetched = true;
  const favicon = await fetchFavicon(task.url);
  const current = store.getState().tasks.find((item) => item.id === task.id);
  if (!current) return;
  if (favicon) {
    current.iconData = favicon;
    current.updatedAt = Date.now();
  }
  current.faviconFetched = true;
  store.save();
  if (favicon) sendToRenderer(C.IPC.EVT_TASK_ADDED, current);
}

function refreshFavicons() {
  const state = store.getState();
  const candidates = state.tasks
    .filter((task) => task.url && /^https?:/i.test(task.url) && !task.faviconFetched)
    .slice(0, 20);
  if (!candidates.length) return;

  let cursor = 0;
  async function worker() {
    while (cursor < candidates.length) {
      const task = candidates[cursor];
      cursor += 1;
      await attachFavicon(task);
    }
  }
  Promise.all(Array.from({ length: Math.min(4, candidates.length) }, worker));
}

// —— 剪贴板监听 ——

function startClipboardWatch() {
  stopClipboardWatch();
  const state = store.getState();
  if (!state.settings.clipboardWatch) return;

  // 记录启动时剪贴板内容，避免把启动前复制的旧网址自动加进来。
  try {
    lastClipboardUrl = clipboard.readText() || '';
  } catch (err) {
    lastClipboardUrl = '';
  }
  clipboardTimer = setInterval(checkClipboard, C.CLIPBOARD_POLL_MS);
}

function stopClipboardWatch() {
  if (clipboardTimer) {
    clearInterval(clipboardTimer);
    clipboardTimer = null;
  }
}

function checkClipboard() {
  if (!store.getState().settings.clipboardWatch) return;

  let text = '';
  try {
    text = clipboard.readText();
  } catch (err) {
    return;
  }
  if (!text || text.length > C.MAX_CLIPBOARD_CHARS) return;

  const url = taskUtils.normalizeUrl(text.trim());
  if (!url) return;
  if (url === lastClipboardUrl) return;
  lastClipboardUrl = url;

  const state = store.getState();
  if (state.tasks.some((task) => String(task.url || '').trim() === url)) return;

  const task = addTask({ title: '', url, app: '剪贴板', icon: '📋' });
  toast(`已从剪贴板暂存：${task.title}`);
}

// —— 设置 / 窗口控制 ——

function applySettings(previous) {
  const state = store.getState();
  const settings = state.settings;

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(!!settings.alwaysOnTop, 'floating');
    mainWindow.setOpacity(Math.min(1, Math.max(0.35, Number(settings.opacity) || 1)));
  }

  const changed = !previous || previous.clipboardWatch !== settings.clipboardWatch;
  if (changed) startClipboardWatch();
}

function updateSettings(patch) {
  const state = store.getState();
  const previous = { ...state.settings };
  const allowed = ['mode', 'alwaysOnTop', 'clipboardWatch', 'opacity', 'openBehavior'];

  for (const key of allowed) {
    if (patch && key in patch) state.settings[key] = patch[key];
  }
  state.settings.opacity = Math.min(1, Math.max(0.35, Number(state.settings.opacity) || 1));

  applySettings(previous);
  store.save();
  return state.settings;
}

function togglePin() {
  const state = store.getState();
  state.settings.alwaysOnTop = !state.settings.alwaysOnTop;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(!!state.settings.alwaysOnTop, 'floating');
  }
  store.save();
  return state.settings.alwaysOnTop;
}

async function pickAppIcon() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择要绑定的应用',
    properties: ['openFile'],
    filters: [{ name: '应用程序', extensions: ['exe'] }],
  });
  if (result.canceled || !result.filePaths || !result.filePaths[0]) return null;
  const info = await grabber.iconForExe(result.filePaths[0]);
  if (!info) return null;
  return { ...info, exePath: result.filePaths[0] };
}

// —— IPC 注册 ——

function registerIpc() {
  ipcMain.handle(C.IPC.DATA_LOAD, () => {
    const state = store.getState();
    return { tasks: state.tasks, settings: state.settings };
  });

  ipcMain.handle(C.IPC.TASK_ADD, (event, text) => {
    const task = addTask({ title: String(text || '').trim() });
    // 直接输入网址时，后台取网页 <title> 替换域名标题，用户已改名则不覆盖。
    if (task.url && /^https?:/i.test(task.url)) {
      const originalTitle = task.title;
      fetchPageTitle(task.url).then((title) => {
        if (!title) return;
        const current = store.getState().tasks.find((item) => item.id === task.id);
        if (!current || current.title !== originalTitle || title === current.title) return;
        current.title = title;
        current.updatedAt = Date.now();
        store.save();
        sendToRenderer(C.IPC.EVT_TASK_ADDED, current);
      });
      attachFavicon(task);
    }
    return task;
  });
  ipcMain.handle(C.IPC.TASK_UPDATE, (event, id, patch) => updateTask(id, patch));
  ipcMain.handle(C.IPC.TASK_DELETE, (event, id) => deleteTask(id));
  ipcMain.handle(C.IPC.TASK_TOGGLE, (event, id, done) => toggleTask(id, done));
  ipcMain.handle(C.IPC.TASK_MOVE, (event, payload) => moveTask(payload));
  ipcMain.handle(C.IPC.TASK_UNDO_MOVE, () => {
    const snapshot = moveUndoStack.pop();
    if (!snapshot) return null;
    const state = store.getState();
    applyOrderSnapshot(state, snapshot);
    store.save();
    return state.tasks;
  });
  ipcMain.handle(C.IPC.TASK_IMPORT_LINKS, (event, text) => importLinks(text));

  ipcMain.handle(C.IPC.APP_PICK, () => pickAndAdd());
  ipcMain.handle(C.IPC.APP_PICK_ICON, () => pickAppIcon());

  ipcMain.handle(C.IPC.APP_ACTIVATE, async (event, ref) => {
    const data = ref || {};
    const pid = Number(data.pid) || 0;
    const proc = String(data.proc || '').trim();
    const hasWindow = pid > 0 || !!proc || !!data.exePath;

    // 1) 优先唤醒已存在的来源窗口
    if (pid > 0 || proc) {
      const found = await grabber.activateWindow({
        pid,
        proc,
        title: String(data.title || ''),
      });
      if (found && found.ok) {
        return { ok: true, action: 'focused', foreground: !!found.foreground, already: !!found.already };
      }
    }

    // 2) 窗口不在了：有链接就打开链接
    if (data.url) {
      const safe = taskUtils.normalizeUrl(data.url);
      if (safe) {
        try {
          await shell.openExternal(safe);
          return { ok: true, action: 'opened' };
        } catch (err) {
          // 继续尝试启动本地应用
        }
      }
    }

    // 3) 没有链接 / 链接打开失败：尝试启动来源应用
    if (hasWindow) {
      const launched = await grabber.launchApp({
        exePath: data.exePath,
        proc,
        app: data.app,
      });
      if (launched) return { ok: true, action: 'launched' };
    }

    return { ok: false, action: 'none' };
  });

  ipcMain.handle(C.IPC.SETTINGS_UPDATE, (event, patch) => updateSettings(patch));
  ipcMain.handle(C.IPC.WINDOW_PIN, () => togglePin());
  ipcMain.handle(C.IPC.WINDOW_HIDE, () => {
    if (mainWindow) mainWindow.hide();
    return true;
  });
  ipcMain.handle(C.IPC.APP_QUIT, () => {
    quitApp();
    return true;
  });

  ipcMain.handle(C.IPC.SHELL_OPEN, async (event, url) => {
    const safe = taskUtils.normalizeUrl(url);
    if (!safe) return false;
    await shell.openExternal(safe);
    return true;
  });
  ipcMain.on(C.IPC.OVERLAY_PICK, (event, payload) => finishPick(payload || null));
  ipcMain.on(C.IPC.OVERLAY_CANCEL, () => finishPick(null));
}

// —— 启动 / 退出 ——

app.whenReady().then(() => {
  store.load();
  registerIpc();
  createMainWindow();
  createTray();
  registerShortcuts();
  applySettings(null);
});

app.on('activate', () => showMain());

// 关掉窗口不退出，托盘常驻。
app.on('window-all-closed', () => {});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopClipboardWatch();
  clearTimeout(boundsTimer);
  destroyTitleWindows();
  if (pickState) {
    clearTimeout(pickState.timer);
    pickState = null;
  }
  closeOverlays();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});
