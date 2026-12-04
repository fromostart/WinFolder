# WinFolder · 窗口暂存夹

> 把窗口收进待办清单，需要时一键唤回。

常驻 Windows 桌面的待办小窗：记录任务、拾取任意窗口、树形分组、点一下就把窗口找回来。数据全部保存在本地，不需要账号。

<p align="center">
  <img width="400" alt="WinFolder" src="https://github.com/user-attachments/assets/2082fea2-b08a-481a-bdd9-c4ca01bdba2d" />
</p>
## 能做什么

- **拾取窗口**：框选任意窗口（浏览器、聊天、文件夹、终端），任务自动带上图标、进程和当前标签页网址。
- **一键唤醒**：窗口还开着就切到前台；窗口关了就打开链接，没有链接就启动对应程序。
- **树形清单**：任务可以无限嵌套，每层分支有自己的颜色；拖到左侧连接线还能整体换层级。
- **网页也能收**：顶部粘贴链接自动补全网页标题和图标；支持一次导入多行链接。
- **轻量常驻**：无边框、可置顶、快捷键呼出，关掉窗口不退出，托盘常驻。
- **本地优先**：所有数据存在一个本地 JSON 文件里，不上传、不登录。

## 快速开始

直接下载运行：

- `WinFolder-Portable-1.0.0-x64.exe`：免安装，双击即用
- `WinFolder-Setup-1.0.0-x64.exe`：安装版，带开始菜单和桌面快捷方式

从源码运行：

```powershell
npm install
npm start
```

打包：

```powershell
npm run dist
```

## 常用操作

| 操作 | 方式 |
| --- | --- |
| 拾取窗口 | `Ctrl+Shift+Q`，或工具条「拾取」 |
| 显示 / 隐藏 | `Ctrl+Shift+E` |
| 新建任务 | 顶部输入框回车 |
| 完成 / 恢复 | 卡片左侧圆圈 |
| 编辑详情 | 卡片右侧 ✎（标题 / 备注 / 网址 / 绑定应用） |
| 唤醒窗口 | 卡片图标或 🪟 按钮 |
| 树形分组 | 拖到卡片 = 子任务；拖到卡片顶部 = 同级排序；拖到左侧连接线 = 换层级 |

## 数据

`%APPDATA%\winfolder\winfolder-data.json`，结构为 `{ tasks, settings }`，每次变更即时写盘，窗口位置和大小也会记住。

## 开发

```
src/
├── shared/constants.js   # IPC 通道、快捷键、默认设置、配色
├── main/                 # 主进程：窗口 / 托盘 / IPC、拾取、存储、网页标题
├── preload/              # IPC 白名单桥 window.bridge
└── renderer/             # 界面：树形清单、拖拽、编辑、拾取遮罩
scripts/
├── pick_window.ps1       # Point / Activate / Launch / Icon 四个窗口动作
├── make_icon.ps1         # 生成 assets 图标
└── start.js              # 启动入口
```

几个约定：

- `scripts/pick_window.ps1` 必须保存为 UTF-8 with BOM，否则 PowerShell 5.1 读中文注释会解析失败。
- 拾取遮罩按显示器逐个创建，并处理竖屏旋转和混合 DPI。
- 打包前先退出正在运行的实例，否则便携版 exe 会被占用。

## License

MIT
