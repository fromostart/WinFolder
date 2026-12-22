# winfolder

**不用打开100个窗口啦，也别再为了找窗口翻历史记录。**

把浏览器、VS Code、文件夹、聊天窗口收进一张待办清单；需要时点一下，就回到当时的窗口或网页。全程本地保存，不登录、不上传。

<p align="center">
  <a href="https://github.com/fromostart/WinFolder/releases/latest"><img src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-%E5%AE%89%E8%A3%85%E7%89%88-0078D4?style=for-the-badge&amp;logo=windows&amp;logoColor=white" alt="下载安装版"></a>
  <a href="https://github.com/fromostart/WinFolder/releases/latest"><img src="https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-%E4%BE%BF%E6%90%BA%E7%89%88-00A4EF?style=for-the-badge&amp;logo=windows&amp;logoColor=white" alt="下载便携版"></a>
  <a href="https://github.com/fromostart/WinFolder/releases"><img src="https://img.shields.io/github/v/release/fromostart/WinFolder?style=for-the-badge&amp;logo=github&amp;label=Release&amp;color=181717" alt="最新版本"></a>
</p>

<p align="center">
  <img src="docs/winfolder-demo.gif" alt="winfolder 演示" width="720" />
</p>

## 它帮你做什么

写课设、赶报告时，资料散在十几个窗口里。普通待办只记「要做什么」，winfolder 还记「当时在哪个窗口」。

- **一键收下窗口**：`Ctrl+Shift+Q`，再点一下正在看的窗口，图标、程序名、网页地址自动记好。
- **点一下就回去**：窗口还开着就切到前台；关掉了就打开当时的网址。
- **拖一拖分好组**：把「文档」「代码」「小组讨论」拖到同一个项目下，用不同颜色一眼分清。
- **顺手收网页**：直接粘贴网址，自动补好网页标题和图标。

## 三步上手

1. 下载安装版或便携版，双击运行（Windows 10 / 11，64 位）。
2. 按 `Ctrl+Shift+Q` 拾取正在看的浏览器、VS Code 或文件夹；把相关卡片拖到一起。
3. 关掉窗口后点卡片图标，自动回到原来的页面。按 `Ctrl+Shift+E` 随时呼出 / 收起小窗。

先不想安装？打开 [交互式体验原型](docs/winfolder-demo.html)，在浏览器里直接试。

## 放心用

- 数据只存在本机 `%APPDATA%\winfolder\winfolder-data.json`，不上传、不登录；换电脑复制这个文件即可。
- 安装包未做代码签名，首次运行若弹出 SmartScreen，点「更多信息 → 仍要运行」。
- 小窗默认置顶，点标题栏「─」左键收进托盘，右键「─」退出。

## License

MIT
