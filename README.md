# 强制内嵌站点（GitHub Pages 版）

> 需要手把手的逐步操作？请看 [操作指南.md](./操作指南.md)。
> 需要解决「微信里仍被检测到微信」？请看 [proxy/README.md](./proxy/README.md)。

**当前部署状态（已上线）**

| 项目 | 地址 |
| --- | --- |
| 前台（GitHub Pages） | https://mo123456yan-debug.github.io/redirect-site/ |
| 后台（GitHub Pages） | https://mo123456yan-debug.github.io/redirect-site/admin.html |
| **前台（Altare，推荐在微信里用）** | **https://embed-site.go.altare.global/** |
| 后台（Altare） | https://embed-site.go.altare.global/admin.html |
| 仓库 | https://github.com/mo123456yan-debug/redirect-site |
| 反向代理（Altare Edge Function） | https://ua-proxy.go.altare.global/ |

`config.json` 的 `proxyBase` 已填为上述代理地址，第二层 UA 清洗**已启用**：微信里打开时，目标站收到的是 Chrome 请求头，目标页自身也读不到微信对象。

两个站点**共用同一份配置**：Altare 站点的 `/config.json` 实时从 GitHub 仓库同步，所以后台改一次，两边同时生效。整站与代理都跑在 Altare Edge Functions（免费额度、免 GitHub 授权），代码见 `embed-site/index.ts`，重新部署用 `deploy_embed_function.py`。

一个**纯静态**的「网页套网页」站点：访客打开你的网址后，目标网页**始终显示在你自己的页面内部**（iframe），顶部保留你的工具栏。

**本版本已强制锁定内嵌**：

- 没有整页跳转模式，没有倒计时，没有「新窗口打开」按钮，没有后台「打开方式」开关；
- `config.json` 里不再有 `mode` / `delay` 字段，前台也不读取任何 `?mode=` 参数；
- iframe 的 `sandbox` **不含** `allow-top-navigation` / `allow-popups`，目标网页无法把自己弹出成整页或新窗口。

**浏览器识别分两层**：

| 层 | 实现 | 作用范围 |
| --- | --- | --- |
| 父页面 | `assets/chrome-ua.js` | 本页 JS 读 `navigator.userAgent` / `userAgentData` / `vendor` / `window.chrome` 一律得到 Chrome 131 |
| 目标页（可选） | `proxy/worker.js` 或 `proxy/server.js` | 代理改写 **HTTP 请求头 UA** + 注入脚本清洗目标页自己的 `navigator` 与微信注入对象 |

第二层**已启用**：`proxyBase` 填的是已部署的 Altare Edge Function 地址（见上方部署状态）；留空才会退回纯静态直连。

```
访客打开 index.html
      ↓ <head> 最早加载 chrome-ua.js（父页面伪装为 Chrome）
      ↓ 读取
  config.json  ←── 后台 admin.html 通过 GitHub API 改写
      ↓
  ├─ proxyBase 为空：iframe 直连目标网址（纯静态，当前未使用）
  └─ proxyBase 有值：iframe 走反向代理 → 代理用 Chrome UA 取回页面 → 注入清洗脚本 ← 当前
      ↓
  目标网页内嵌显示（锁死，无法跳出）
```

## ⚠️ 两个必须知道的技术边界

### 1. 不是所有网站都能被内嵌

绝大多数主流站点（GitHub、Google、百度、淘宝、微信等）会返回 `X-Frame-Options: DENY/SAMEORIGIN` 或 CSP `frame-ancestors`，浏览器会显示空白或「拒绝连接」。这是对方网站的安全策略，**纯前端无法绕过**。

> 当前目标 `https://ad.muawink.cc/index.php/mall/205` 已实测无嵌入限制，可正常内嵌。
> 由于已锁定内嵌，换成不能嵌的网址时**没有兜底**，只能换回一个允许嵌入的网址（反向代理可顺带剥离这些响应头）。

### 2. UA 伪装的作用范围（微信场景必读）

`chrome-ua.js` 只改**父页面**的 JS 上下文。在微信 WebView 里，目标站仍能从三处识别出微信：

| 检测位置 | 由谁控制 | 纯前端能否改 |
| --- | --- | --- |
| HTTP 请求头 `User-Agent`（含 `MicroMessenger`） | 浏览器内核 | 不能，属于「禁止脚本修改的请求头」 |
| 目标页自己的 `navigator.userAgent` | 跨域 iframe 内部 window | 不能，父页面 JS 无权访问 |
| `WeixinJSBridge` / `__wxjs_environment` | 微信 WebView 注入 | 不能，父页面碰不到 |

原因：`User-Agent` 属于浏览器控制的禁止修改请求头，`fetch` / `XMLHttpRequest` / Service Worker 都不能改；跨域 iframe 的 `window` 与父页面隔离。

**要彻底解决**：加一层服务端反向代理，由代理用 Chrome UA 向目标站发起请求、在返回 HTML 的 `<head>` 最前面注入清洗脚本、剥离 `X-Frame-Options` / CSP。项目已提供两份可直接部署的实现：

- [`proxy/server.js`](./proxy/server.js) — Node 零依赖单文件，适合国内云主机 / 本地验证（**推荐**）
- [`proxy/worker.js`](./proxy/worker.js) — Cloudflare Workers 版

部署后在 `config.json` 填 `proxyBase` 即启用，详见 [proxy/README.md](./proxy/README.md) 与操作指南第八节。GitHub Pages 本身跑不了服务端，所以这一步必须额外部署。

## 为什么这样设计

GitHub Pages **只能托管静态文件**，跑不了 Node.js / PHP / 数据库这类传统后端。所以把 GitHub 仓库本身当作「后端」：

| 角色 | 文件 | 作用 |
| --- | --- | --- |
| 数据库 | `config.json` | 存放目标网址、代理地址、开关、标题 |
| 管理后台 | `admin.html` | 可视化编辑，通过 GitHub REST API 提交更改 |
| 前台 | `index.html` | 读取配置并内嵌目标网页 |
| UA 伪装 | `assets/chrome-ua.js` | 父页面浏览器识别统一为 Google Chrome |
| 可选代理 | `proxy/*` | 请求头 UA 改写 + 目标页清洗（需额外部署） |

好处：零成本、零运维、自带版本历史（每次改地址都是一条 commit，随时可回滚）。

## 文件结构

```
redirect-site/
├── index.html            # 前台：内嵌容器（强制锁定）
├── admin.html            # 后台：可视化管理页
├── config.json           # 配置：目标网址 + 可选代理地址
├── assets/
│   ├── style.css         # 共用样式
│   ├── chrome-ua.js      # 父页面 UA 伪装为 Chrome
│   ├── app.js            # 前台内嵌逻辑（含 proxyBase 开关）
│   └── admin.js          # 后台 + GitHub API 逻辑
├── proxy/
│   ├── server.js         # Node 零依赖反向代理
│   ├── worker.js         # Cloudflare Worker 反向代理
│   └── README.md         # 代理部署与验证说明
├── README.md
├── 操作指南.md
├── .gitignore
└── LICENSE
```

## 快速开始（3 步）

### 1. 上传到 GitHub 仓库

新建 **Public** 仓库，把本目录全部文件（含 `assets`、`proxy`）拖进 `Add file` → `Upload files` → `Commit changes`。⚠️ 不要连外层文件夹一起拖。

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
  "proxyBase": "https://ua-proxy.go.altare.global/",
  "enabled": true,
  "title": "网页内嵌预览",
  "description": "下方正在显示由管理后台指定的网页。",
  "updatedAt": "2026-12-11T04:20:00.000Z"
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `target` | string | **目标网址**，必须 `http://` / `https://`；其他协议会被拒绝 |
| `proxyBase` | string | **反向代理地址**，当前为 `https://ua-proxy.go.altare.global/`（已启用）；留空 = 直连，见 [proxy/README.md](./proxy/README.md)。支持 `?url={url}` 占位符 |
| `enabled` | boolean | `false` 时前台显示「显示已暂停」，不加载 iframe |
| `title` | string | 顶部工具栏标题 |
| `description` | string | 备用说明文案 |
| `updatedAt` | string | 更新时间，后台发布时自动写入 |

> 没有 `mode`、没有 `delay`。打开方式由代码锁死，不提供任何配置或 URL 参数来切换。

**调试**：浏览器控制台输入 `window.__CHROME_UA__` 可查看父页面伪装后的 UA；走代理时，在目标页上下文里读 `navigator.userAgent` 也应是 Chrome。

---

## 常见问题

**微信里打开，目标站还是检测到微信？** 纯前端做不到改请求头和跨域 iframe 的 `navigator`。按 [proxy/README.md](./proxy/README.md) 部署反向代理，并把 `config.json` 的 `proxyBase` 填成代理地址即可。

**内嵌后是空白 / 拒绝连接？** 目标网站禁止被 iframe 嵌入。已锁定内嵌，无兜底，只能换成允许嵌入的网址；反向代理会剥离 `X-Frame-Options` / CSP，可顺带解决。

**改完没生效？** Pages CDN 缓存通常 1–2 分钟，最多约 10 分钟。`Ctrl + F5` 强刷，或地址后加 `?v=2`。前台读取配置已带 `no-store` 和随机参数。

**本地预览？** 不要双击 `index.html`（`file://` 会拦截读取 JSON）：

```bash
python -m http.server 8000
# 打开 http://localhost:8000/ 和 /admin.html
```

**目标是 http（非 https）？** Pages 是 https 页面，浏览器会以混合内容为由拦截 http 的 iframe。请使用 https 目标。

**怎么验证 UA 伪装生效？** 打开前台，控制台执行 `navigator.userAgent` 和 `navigator.userAgentData.platform`，应返回 Chrome 131。注意这验证的是**父页面上下文**；要验证目标页，需在代理模式下检查。

**Token 安全吗？** 只存在当前浏览器 localStorage（勾选「记住设置」时），不写进仓库文件；建议用 fine-grained token 只授权单个仓库的 Contents 读写。泄露时立刻 Revoke。

---

## 安全须知

- **绝对不要**把 Personal Access Token 写进 `config.json`、README、commit message 或任何会被提交的文件。
- 前台对 `target` 与 `proxyBase` 都做协议白名单校验，只接受 `http` / `https`。
- 反向代理必须配置**域名白名单**（默认只允许 `ad.muawink.cc`），不要设成 `*`，避免变成开放代理。
- iframe 的 `sandbox` 不含 `allow-top-navigation` / `allow-popups`，既防止被嵌页面劫持整站导航，也保证「强制锁定内嵌」不被绕过。
- 请确保对被内嵌页面有权展示，且用途符合微信平台与目标站的服务条款；代理用于展示兼容，不用于绕过平台风控。

## 许可

MIT License，可自由修改和使用。
