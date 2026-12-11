# 强制内嵌站点（GitHub Pages 版）

> 需要手把手的逐步操作？请看 [操作指南.md](./操作指南.md)。

一个**纯静态**的「网页套网页」站点：访客打开你的网址后，目标网页**始终显示在你自己的页面内部**（iframe），顶部保留你的工具栏。

**本版本已强制锁定内嵌**：

- 没有整页跳转模式，没有倒计时，没有「新窗口打开」按钮，没有后台「打开方式」开关；
- `config.json` 里不再有 `mode` / `delay` 字段，前台也不读取任何 `?mode=` 参数；
- iframe 的 `sandbox` **不含** `allow-top-navigation` / `allow-popups`，目标网页无法把自己弹出成整页或新窗口。

**浏览器识别**：页面内置 `assets/chrome-ua.js`，把本页 JS 环境中的浏览器标识统一伪装为 **Google Chrome**（`navigator.userAgent`、`userAgentData`、`vendor`、`platform`、`window.chrome` 等）。

```
访客打开 index.html
      ↓ <head> 最早加载 chrome-ua.js（伪装为 Chrome）
      ↓ 读取
  config.json  ←── 后台 admin.html 通过 GitHub API 改写
      ↓
  iframe 内嵌显示目标网页（锁死，无法跳出）
```

## ⚠️ 两个必须知道的技术边界

### 1. 不是所有网站都能被内嵌

绝大多数主流站点（GitHub、Google、百度、淘宝、微信等）会返回 `X-Frame-Options: DENY/SAMEORIGIN` 或 CSP `frame-ancestors`，浏览器会显示空白或「拒绝连接」。这是对方网站的安全策略，**纯前端无法绕过**。

> 当前目标 `https://ad.muawink.cc/index.php/mall/205` 已实测无嵌入限制，可正常内嵌。
> 由于已锁定内嵌，换成不能嵌的网址时**没有兜底**，只能换回一个允许嵌入的网址。

### 2. UA 伪装的作用范围（重要）

| 能改 | 不能改 |
| --- | --- |
| 本页所有脚本读取 `navigator.userAgent` / `userAgentData` / `vendor` / `platform` / `window.chrome` 得到的值 | 浏览器实际发出的 **HTTP `User-Agent` 请求头** |
| 本页环境被第三方检测脚本识别为 Chrome | **跨域 iframe 内部页面**自己的 `navigator`（浏览器内核隔离） |

也就是说：如果目标网站是*在本页上下文*做浏览器判断 → 会被识别为 Chrome；如果它是*自己页面里*读 `navigator` 或*服务端*读请求头 → 仍是访客的真实浏览器。

原因：`User-Agent` 属于浏览器控制的「禁止修改的请求头」，`fetch` / `XMLHttpRequest` / Service Worker 都不能改；跨域 iframe 的 `window` 与父页面隔离，父页面脚本无法触碰。

**若必须连请求头一起伪装（或绕过 `X-Frame-Options`）**：需要一层服务端反向代理，由代理转发请求时改写 `User-Agent` 并剥离禁止嵌入的响应头。可选 Cloudflare Workers / Vercel Edge Functions / 自建 Nginx。这已不是纯静态 GitHub Pages 方案，需要额外部署，但配置仍在 `config.json`，后台逻辑不用改。

## 为什么这样设计

GitHub Pages **只能托管静态文件**，跑不了 Node.js / PHP / 数据库这类传统后端。所以把 GitHub 仓库本身当作「后端」：

| 角色 | 文件 | 作用 |
| --- | --- | --- |
| 数据库 | `config.json` | 存放目标网址、开关、标题 |
| 管理后台 | `admin.html` | 可视化编辑，通过 GitHub REST API 提交更改 |
| 前台 | `index.html` | 读取配置并内嵌目标网页 |
| UA 伪装 | `assets/chrome-ua.js` | 统一浏览器识别为 Google Chrome |

好处：零成本、零运维、自带版本历史（每次改地址都是一条 commit，随时可回滚）。

## 文件结构

```
redirect-site/
├── index.html            # 前台：内嵌容器（强制锁定）
├── admin.html            # 后台：可视化管理页
├── config.json           # 配置：目标网址
├── assets/
│   ├── style.css         # 共用样式
│   ├── chrome-ua.js      # 浏览器识别伪装为 Chrome
│   ├── app.js            # 前台内嵌逻辑
│   └── admin.js          # 后台 + GitHub API 逻辑
├── README.md
├── 操作指南.md
├── .gitignore
└── LICENSE
```

## 快速开始（3 步）

### 1. 上传到 GitHub 仓库

新建 **Public** 仓库，把本目录全部文件（含 `assets`）拖进 `Add file` → `Upload files` → `Commit changes`。⚠️ 不要连外层文件夹一起拖。

或命令行：

```bash
git init
git add .
git commit -m "init: locked embed portal"
git branch -M main
git remote add origin https://github.com/你的用户名/仓库名.git
git push -u origin main
```

### 2. 开启 GitHub Pages

`Settings` → `Pages` → Source 选 **Deploy from a branch** → `main` / `/(root)` → `Save`。等 1–2 分钟。

- 前台：`https://你的用户名.github.io/仓库名/`
- 后台：`https://你的用户名.github.io/仓库名/admin.html`

### 3. 修改目标网址

三种方式任选其一，详见 [操作指南.md](./操作指南.md)：

| 方式 | 适合场景 | 是否需要 Token |
| --- | --- | --- |
| A. 直接编辑 `config.json` | 偶尔改一次、最省事 | 不需要 |
| B. 后台一键发布 | 经常改、要可视化界面 | 需要 |
| C. 后台生成后手动复制/下载 | 不想给 Token | 不需要 |

---

## config.json 字段说明

```json
{
  "target": "https://ad.muawink.cc/index.php/mall/205",
  "enabled": true,
  "title": "网页内嵌预览",
  "description": "下方正在显示由管理后台指定的网页。",
  "updatedAt": "2026-12-11T03:58:00.000Z"
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `target` | string | **目标网址**，必须 `http://` / `https://`；其他协议会被拒绝 |
| `enabled` | boolean | `false` 时前台显示「显示已暂停」，不加载 iframe |
| `title` | string | 顶部工具栏标题 |
| `description` | string | 备用说明文案 |
| `updatedAt` | string | 更新时间，后台发布时自动写入 |

> 没有 `mode`、没有 `delay`。打开方式由代码锁死，不提供任何配置或 URL 参数来切换。

**调试**：在浏览器控制台输入 `window.__CHROME_UA__` 可查看当前伪装后的 UA 字符串。

---

## 常见问题

**内嵌后是空白 / 拒绝连接？** 目标网站禁止被 iframe 嵌入。已锁定内嵌，无兜底，只能换成允许嵌入的网址，或改用服务端反向代理方案。

**改完没生效？** Pages CDN 缓存通常 1–2 分钟，最多约 10 分钟。`Ctrl + F5` 强刷，或地址后加 `?v=2`。前台读取配置已带 `no-store` 和随机参数。

**本地预览？** 不要双击 `index.html`（`file://` 会拦截读取 JSON）：

```bash
python -m http.server 8000
# 打开 http://localhost:8000/ 和 /admin.html
```

**目标是 http（非 https）？** Pages 是 https 页面，浏览器会以混合内容为由拦截 http 的 iframe。请使用 https 目标。

**怎么验证 UA 伪装生效？** 打开前台，在浏览器控制台执行 `navigator.userAgent` 和 `navigator.userAgentData.platform`，应返回 Chrome 131 / Windows（或对应平台）。注意这验证的是**本页上下文**，不代表目标站收到的请求头。

**Token 安全吗？** 只存在当前浏览器 localStorage（勾选「记住设置」时），不写进仓库文件；建议用 fine-grained token 只授权单个仓库的 Contents 读写。泄露时立刻 Revoke。

---

## 安全须知

- **绝对不要**把 Personal Access Token 写进 `config.json`、README、commit message 或任何会被提交的文件。
- 前台对 `target` 做协议白名单校验，只接受 `http` / `https`。
- iframe 的 `sandbox` 不含 `allow-top-navigation` / `allow-popups`，既防止被嵌页面劫持整站导航，也保证「强制锁定内嵌」不被绕过。

## 许可

MIT License，可自由修改和使用。
