// 主窗口 IPC 白名单桥：渲染层只能通过这些固定方法访问主进程能力。

const { contextBridge, ipcRenderer } = require('electron');
const { IPC, TASK_COLORS } = require('../shared/constants');

const EVENT_CHANNELS = [IPC.EVT_TASK_ADDED, IPC.EVT_APP_CAPTURED, IPC.EVT_TOAST];

function invoke(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args);
}

function on(channel, handler) {
  if (!EVENT_CHANNELS.includes(channel) || typeof handler !== 'function') {
    return () => {};
  }
  const listener = (event, payload) => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('bridge', {
  // 常量透传，避免渲染层再抄一份配色
  constants: { taskColors: TASK_COLORS.slice() },
  events: {
    TASK_ADDED: IPC.EVT_TASK_ADDED,
    APP_CAPTURED: IPC.EVT_APP_CAPTURED,
    TOAST: IPC.EVT_TOAST,
  },

  loadData: () => invoke(IPC.DATA_LOAD),

  addTask: (text) => invoke(IPC.TASK_ADD, text),
  updateTask: (id, patch) => invoke(IPC.TASK_UPDATE, id, patch),
  deleteTask: (id) => invoke(IPC.TASK_DELETE, id),
  toggleDone: (id, done) => invoke(IPC.TASK_TOGGLE, id, done),
  moveTask: (payload) => invoke(IPC.TASK_MOVE, payload),
  undoMove: () => invoke(IPC.TASK_UNDO_MOVE),
  importLinks: (text) => invoke(IPC.TASK_IMPORT_LINKS, text),

  pickWindow: () => invoke(IPC.APP_PICK),
  activateWindow: (ref) => invoke(IPC.APP_ACTIVATE, ref),
  pickAppIcon: () => invoke(IPC.APP_PICK_ICON),

  updateSettings: (patch) => invoke(IPC.SETTINGS_UPDATE, patch),
  togglePin: () => invoke(IPC.WINDOW_PIN),
  hideWindow: () => invoke(IPC.WINDOW_HIDE),
  quitApp: () => invoke(IPC.APP_QUIT),

  openUrl: (url) => invoke(IPC.SHELL_OPEN, url),

  on,
});
