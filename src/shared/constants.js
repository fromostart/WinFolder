// 全局常量：IPC 通道、快捷键、默认配置、任务配色集中在此，避免魔法字符串散落。

const APP_ID = 'com.winfolder.app';
const PRODUCT_NAME = 'winfolder';
const WINDOW_TITLE = 'winfolder';

// 所有 IPC 通道名集中声明，主进程 / preload / 渲染层共用同一份。
const IPC = {
  DATA_LOAD: 'data:load',

  TASK_ADD: 'task:add',
  TASK_UPDATE: 'task:update',
  TASK_DELETE: 'task:delete',
  TASK_TOGGLE: 'task:toggle',
  TASK_MOVE: 'task:move',
  TASK_UNDO_MOVE: 'task:undoMove',
  TASK_IMPORT_LINKS: 'task:importLinks',

  APP_PICK: 'app:pick',
  APP_ACTIVATE: 'app:activate',
  APP_PICK_ICON: 'app:pickIcon',

  SETTINGS_UPDATE: 'settings:update',
  WINDOW_PIN: 'window:pin',
  WINDOW_HIDE: 'window:hide',
  APP_QUIT: 'app:quit',

  SHELL_OPEN: 'shell:open',

  // 主进程 -> 渲染层事件
  EVT_TASK_ADDED: 'task:added',
  EVT_APP_CAPTURED: 'app:captured',
  EVT_TOAST: 'toast',

  // 遮罩窗口 -> 主进程
  OVERLAY_PICK: 'overlay:pick',
  OVERLAY_CANCEL: 'overlay:cancel',
};

const HOTKEYS = {
  PICK: 'CommandOrControl+Shift+Q',
  TOGGLE: 'CommandOrControl+Shift+E',
};

const DEFAULT_SETTINGS = {
  mode: 'tree',
  alwaysOnTop: true,
  clipboardWatch: false,
  width: 340,
  height: 600,
  opacity: 1,
  openBehavior: 'done',
  x: null,
  y: null,
};

// 树形分支配色（GitLens 风格，兄弟分支轮换取色）
const TASK_COLORS = [
  '#007AFF',
  '#FF9500',
  '#34C759',
  '#AF52DE',
  '#FF2D55',
  '#5AC8FA',
  '#FFCC00',
  '#FF3B30',
];

const CLIPBOARD_POLL_MS = 900;
const MAX_CLIPBOARD_CHARS = 4000;

module.exports = {
  APP_ID,
  PRODUCT_NAME,
  WINDOW_TITLE,
  IPC,
  HOTKEYS,
  DEFAULT_SETTINGS,
  TASK_COLORS,
  CLIPBOARD_POLL_MS,
  MAX_CLIPBOARD_CHARS,
};
