# winfolder

**把正在用的窗口收进待办清单，需要时点一下就回到当时的窗口。**

<p align="center">
  <a href="https://github.com/fromostart/WinFolder/releases/latest"><img src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-%E5%AE%89%E8%A3%85%E7%89%88-0078D4?style=for-the-badge&amp;logo=windows&amp;logoColor=white" alt="下载安装版"></a>
  <a href="https://github.com/fromostart/WinFolder/releases/latest"><img src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-%E4%BE%BF%E6%90%BA%E7%89%88-00A4EF?style=for-the-badge&amp;logo=windows&amp;logoColor=white" alt="下载便携版"></a>
  <a href="https://github.com/fromostart/WinFolder/releases"><img src="https://img.shields.io/github/v/release/fromostart/WinFolder?style=for-the-badge&amp;logo=github&amp;label=Release&amp;color=181717" alt="最新版本"></a>
</p>

<p align="center">
  <img src="docs/winfolder-demo.gif" alt="winfolder 演示" width="720" />
</p>

## 它解决什么问题

写课程作业或赶报告时，桌面常常同时开着：课程文档、报错搜索页、VS Code、实验报告文件夹、小组讨论窗口。等第二天回来，待办清单上只写着「继续做课设」，却没说那篇文档在哪个浏览器标签页、那个文件夹叫什么名字。于是只能按十几下 Alt+Tab，再翻一遍浏览器历史。

普通待办清单只记「要做什么」，winfolder 多记一件关键的事：**这件事当时在哪个窗口 / 哪个网页**。它把任务和窗口绑在一起，让你不用重新找一遍。

## 主要功能

- **一键拾取当前窗口**：按 `Ctrl+Shift+Q`（或点工具条「拾取」），再点一下想收的窗口。浏览器、编辑器、文件夹、终端、聊天窗口都可以，任务会自动带上图标、程序名和当前网页地址。
- **点一下回到当时**：点任务卡片上的图标，窗口还开着就直接切到前台；窗口关了就打开当时记录的网址；没有网址就启动对应程序。
- **按项目分组成树**：把「课程文档」「代码」「小组讨论」拖到「数据库课设」这张卡片下，成为一个分支。每个一级分支有独立颜色，一眼看出哪些事属于同一个项目。
- **顺手收网页链接**：在顶部粘贴一条或多条网址，自动补全网页标题和图标；也可以点「链接导入」一次粘贴多行。
- **三种看法**：树形看项目结构；队列按添加顺序编号；堆栈按后进先出，适合临时倒序处理。
- **不占屏、不联网**：小窗默认置顶，可以一直停在桌面角落；关掉窗口只是收进托盘，不会退出。所有数据存在本机一个 JSON 文件里，不需要注册账号。

## 典型使用场景

| 场景 | 怎么用 |
| --- | --- |
| 赶课设 / 写论文 | 把浏览器文献、VS Code、报告文件夹拾取进同一个分支，中途去吃饭或第二天回来，点卡片就能接上原来的进度 |
| 白天多任务切换 | 上午查资料、下午写代码、晚上做社团海报，三个项目各挂一个颜色分支，不用每次重开一排窗口 |
| 临时收藏网页 | 把几篇教程链接一次粘进「链接导入」，自动补好标题，之后点一下直接打开 |
| 会议 / 小组作业 | 拾取聊天窗口和共享文档，做完打勾收进「已完成」，下次还能查到当时打开的页面 |

## 安装

要求：**Windows 10 / 11（64 位）**。

1. 打开 [GitHub Releases](https://github.com/fromostart/WinFolder/releases/latest)，下载下面两个文件之一：
   - `winfolder-Setup-1.1.0-x64.exe`：安装版，双击按提示安装，会创建桌面和开始菜单快捷方式，名称只显示 **winfolder**。
   - `winfolder-Portable-1.1.0-x64.exe`：便携版，不用安装，双击就能运行，适合放到 U 盘或临时电脑上用。
2. 首次运行时 Windows 可能弹出 SmartScreen 提示（安装包未做代码签名），点「更多信息 → 仍要运行」即可。
3. 想先在浏览器里试一次性情，也可以直接打开 [交互式体验原型](docs/winfolder-demo.html)，不需要安装，用模拟窗口体验核心流程。

两个版本共用同一份本地数据，装哪个、换哪个都不会丢任务。

## 3 分钟上手

1. 打开 winfolder，小窗默认置顶在桌面角落。
2. 在浏览器里看一篇资料，按 `Ctrl+Shift+Q`，鼠标点一下浏览器窗口。清单里会多出一条带图标和网址的任务。
3. 再拾取 VS Code 和存放报告的文件夹，把这两张卡片拖到刚才那条任务上，归成同一个项目分支。
4. 关掉浏览器，回到 winfolder 点那条浏览器任务的图标——它会自动打开刚才的网页。
5. 做完的任务点左侧圆圈，会收进底部「已完成」。
6. 不用时点标题栏「─」**左键**隐藏到托盘；按 `Ctrl+Shift+E` 随时呼出；想退出就**右键**「─」或在托盘菜单点「退出」。

## 常用操作

| 操作 | 方式 |
| --- | --- |
| 拾取窗口 | `Ctrl+Shift+Q`，或工具条「⌖ 拾取」 |
| 显示 / 隐藏小窗 | `Ctrl+Shift+E`，或点托盘图标 |
| 新建纯文字待办 | 顶部输入框输入内容后回车 |
| 唤醒窗口 / 打开链接 | 点卡片左侧图标，或卡片上的 🪟 按钮 |
| 编辑标题 / 备注 / 网址 | 点卡片右侧 ✎ |
| 标为完成 / 恢复 | 点卡片左侧圆圈 |
| 归为子任务 | 把卡片拖到另一张卡片上 |
| 同级排序 | 拖到卡片上沿 |
| 调整层级 | 拖到卡片左侧连接线上 |
| 撤回拖拽 | `Ctrl+Z` |
| 最小化到托盘 | 标题栏「─」左键 |
| 退出应用 | 标题栏「─」右键，或托盘菜单「退出」 |
| 切换置顶 | 标题栏 📌（默认开启） |

## 数据保存在哪

默认路径：`%APPDATA%\winfolder\winfolder-data.json`

任务、备注、网址、窗口大小、位置和置顶状态都写在这个文件里，每次改动即时保存，不上传服务器。想备份或换电脑，直接复制这个文件到新电脑的同一路径即可。

## 注意事项

- **不会开机自启**：需要时按 `Ctrl+Shift+E` 或点托盘图标呼出；如果希望开机启动，可把快捷方式放进 Windows 的「启动」文件夹。
- **Firefox 标签页网址可能读不到**：这时可以在卡片 ✎ 编辑里手动填网址，唤醒时同样能打开链接。
- **窗口关掉 ≠ 应用退出**：点标题栏「─」左键或关闭按钮只是收进托盘；要彻底退出请右键「─」或用托盘菜单。
- **数据只在本机**：没有云同步，清理 `%APPDATA%\winfolder` 会清空任务，请先备份 JSON 文件。
- **重新打包前先退出正在运行的实例**，否则便携版 exe 会被占用导致打包失败。

## 从源码运行

```powershell
npm install
npm start
```

打包安装版和便携版：

```powershell
npm run dist
```

源码结构：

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

`scripts/pick_window.ps1` 必须保存为 UTF-8 with BOM，否则 PowerShell 5.1 读中文注释会解析失败。

## License

MIT
