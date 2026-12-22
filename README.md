# AI Pulse · 全球 AI 资讯、工具口碑与油管博主防漏看看板

一个**零构建、手机优先（PWA）**的个人 AI 情报看板，专为解决**“每天看嫌没变化，隔几天看怕漏掉大事件”**的痛点而设计。

## ✨ 核心特性

1. **三层防漏看机制**
   - **🔥 近期必看大事（近 7 天置顶）**：高权重模型发布与刷屏级事件置顶，隔三五天打开一眼补齐。
   - **✨ 上次看过后新增 + 多时间窗切换**：自由切换 `上次后新增` / `24小时` / `近3天` / `近7天` / `全部(30天)`，并支持 `仅看未读` 与 `一键全部已读`。
   - **后台增量保留 30 天**：每 6 小时自动增量合并，绝不因跨天覆盖历史大事。
2. **模型/工具「实战口碑卡」**
   - 不只搬运标题，自动结构化提炼：**核心发布** + **🎯 大家拿它干嘛（真实应用场景）** + **👍 真香点** + **🤔 槽点与局限** + **原帖直达链接**。
3. **YouTube AI 博主专区（海外 + 中文）**
   - 内置 Matt Wolfe、Fireship、AI Explained、Matthew Berman、Two Minute Papers、秋芝2046、Alchain花生（花叔）、数字生命卡兹克等头部频道。
   - 支持在页面内随时 **自定义增删 YouTube 博主**，一键导出 `sources.json`。
4. **随时随地手机查看 + 收藏与笔记**
   - 标准 PWA，iOS Safari / Android Chrome 可一键「添加到主屏幕」，像原生 App 一样打开。
   - 支持收藏加标签（`待试玩` / `工作提效` / `稍后看` / `重要参考`）、个人实战笔记、本地 JSON 备份与 **GitHub Gist 跨设备云同步**。

---

## 💻 本地立即体验（Windows 零安装）

无需安装 Node.js 或 Python，直接双击项目根目录的 **`启动看板.bat`**，浏览器会自动打开 `http://127.0.0.1:8787`。

- 点击顶部刷新按钮 `↻` 会自动触发 Windows 原生抓取脚本 `scripts/update-feed.ps1` 拉取最新 RSS / Hacker News / YouTube 更新。

---

## 📱 5 分钟免费部署到手机（GitHub Pages + 全自动每 6 小时更新）

1. 在 GitHub 新建一个仓库（例如 `ai-pulse-board`），把本文件夹里的全部文件上传/推送上去。
2. 在仓库里打开 **Settings → Pages**：
   - Source 选择 **GitHub Actions**。
3. （推荐）配置大模型自动总结口碑：
   - 打开 **Settings → Secrets and variables → Actions → New repository secret**
   - 添加以下任意一个 Key（推荐 `GEMINI_API_KEY` 或 `DEEPSEEK_API_KEY` 或 `OPENAI_API_KEY`）。
   - 不配也能自动抓取原文和视频更新。
4. 打开 **Actions** 标签页，点 `Auto Update AI Pulse Feed & Deploy Pages` → `Run workflow` 触发首次部署。
5. 部署完成后会得到一个永久免费网址 `https://你的用户名.github.io/ai-pulse-board/`：
   - **iPhone**：用 Safari 打开 → 底部分享按钮 → **添加到主屏幕**
   - **Android**：用 Chrome 打开 → 右上角菜单 → **添加到主屏幕 / 安装应用**
6. 之后 GitHub 会**每 6 小时全自动抓取并更新看板**，手机随时点开看！

---

## ☁️ 手机与电脑同步收藏（可选）

点击看板右上角 **⚙️ 设置 → GitHub Gist 跨设备云同步**：
1. 在 GitHub 生成一个仅勾选 `gist` 权限的 Personal Access Token。
2. 填入 Token 后点击「上传到云端」，记下生成的 `Gist ID`。
3. 在手机上填入同样的 Token 和 `Gist ID` 点「拉取」，即可随时跨设备同步收藏、笔记与已读进度。
