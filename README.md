# winfolder

> 把窗口收进待办清单，需要时一键唤回。

常驻 Windows 桌面的待办小窗：记录任务、拾取任意窗口、树形分组、点一下就把窗口找回来。数据全部保存在本地，不需要账号。

<p align="center">
  <a href="https://github.com/fromostart/WinFolder/releases/latest"><img src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-%E5%AE%89%E8%A3%85%E7%89%88-0078D4?style=for-the-badge&amp;logo=windows&amp;logoColor=white" alt="下载安装版"></a>
  <a href="https://github.com/fromostart/WinFolder/releases/latest"><img src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-%E4%BE%BF%E6%90%BA%E7%89%88-00A4EF?style=for-the-badge&amp;logo=windows&amp;logoColor=white" alt="下载便携版"></a>
  <a href="https://github.com/fromostart/WinFolder/releases"><img src="https://img.shields.io/github/v/release/fromostart/WinFolder?style=for-the-badge&amp;logo=github&amp;label=Release&amp;color=181717" alt="最新版本"></a>
</p>

<p align="center">
  <img src="docs/winfolder-demo.gif" alt="winfolder 演示" width="720" />
</p>

## 能做什么

- **拾取窗口**：框选任意窗口（浏览器、聊天、文件夹、终端），任务自动带上图标、进程和当前标签页网址。
- **一键唤醒**：窗口还开着就切到前台；窗口关了就打开链接，没有链接就启动对应程序。
- **树形清单**：任务可以无限嵌套，每层分支有自己的颜色；拖到左侧连接线还能整体换层级。
- **网页也能收**：顶部粘贴链接自动补全网页标题和图标；支持一次导入多行链接。
- **轻量常驻**：无边框、可置顶、快捷键呼出，关掉窗口不退出，托盘常驻。
- **本地优先**：所有数据存在一个本地 JSON 文件里，不上传、不登录。

## 快速开始

从 [GitHub Releases](https://github.com/fromostart/WinFolder/releases/latest) 下载安装版或便携版，双击即可运行。构建产物名称统一为 `winfolder-...`，安装后的快捷方式和应用名称也只显示 `winfolder`。

也可以先打开 [交互式体验原型](docs/winfolder-demo.html)，不需要安装，浏览器直接体验核心流程。

从源码运行：

```powershell
npm install
npm start
```

打包：

```powershell
npm run dist
```

## 使用方法

打开后窗口**默认置顶**，可以一直放在桌面角落，随时呼出。

- 标题栏「─」：**左键最小化**（隐藏到托盘），**右键退出**应用
- 托盘图标：左键显示 / 隐藏
- 标题栏 📌：切换是否置顶（默认开启）
- 直接关掉窗口不会退出，应用仍留在托盘

## 常用操作

| 操作 | 方式 |
| --- | --- |
| 拾取窗口 | `Ctrl+Shift+Q`，或工具条「拾取」 |
| 显示 / 隐藏 | `Ctrl+Shift+E` |
| 最小化 | 标题栏「─」左键（隐藏到托盘） |
| 退出 | 标题栏「─」右键，或托盘菜单「退出」 |
| 置顶开关 | 标题栏 📌（默认置顶） |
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
