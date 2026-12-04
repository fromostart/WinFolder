// 遮罩窗口 IPC 桥：只允许“完成拾取 / 取消”两个动作。

const { contextBridge, ipcRenderer } = require('electron');
const { IPC } = require('../shared/constants');

contextBridge.exposeInMainWorld('overlayApi', {
  pick: (payload) => ipcRenderer.send(IPC.OVERLAY_PICK, payload || null),
  cancel: () => ipcRenderer.send(IPC.OVERLAY_CANCEL),
});
