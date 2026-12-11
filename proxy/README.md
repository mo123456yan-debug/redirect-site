# 反向代理：让目标站检测不到微信

## 为什么需要它

`assets/chrome-ua.js` 只能改**父页面**的 `navigator.userAgent`。微信 WebView 里，目标站仍能从这三处看到微信：

| 检测位置 | 谁控制 | 纯前端能否改 |
| --- | --- | --- |
| HTTP 请求头 `User-Agent`（含 `MicroMessenger`） | 浏览器内核 | 不能，属于禁止脚本修改的请求头 |
| 目标页自己的 `navigator.userAgent` | 跨域 iframe 内部 window | 不能，父页面 JS 无权访问 |
| `WeixinJSBridge` / `__wxjs_environment` | 微信 WebView 注入 | 不能，父页面碰不到 |

**只有服务端反向代理能解决**：浏览器改为请求你的代理，代理用 Chrome UA 取回目标页，并在返回的 HTML 最前面注入脚本，把目标页自己的 `navigator` 和微信注入对象一并清洗。这样服务端和页内 JS 两处都只看到 Chrome。

> **本站已部署完成（无需再部署）**

| 项目 | 值 |
| --- | --- |
| 平台 | Altare Edge Functions（免费额度） |
| 函数地址 | https://ua-proxy.go.altare.global/ |
| 代码来源 | `worker.js` 经 `altr functions deploy ua-proxy ./deploy-altare --main index.ts` 部署（版本 2） |
| 接入方式 | `redirect-site/config.json` 的 `proxyBase` = `https://ua-proxy.go.altare.global/` |
| 健康检查 | `curl https://ua-proxy.go.altare.global/health` → `ok` |

下面是**备用 / 迁移**用的自建方案。GitHub Pages 纯静态托管跑不了服务端，换平台时再按下面任选一种部署。

---

## 选哪个版本

| 版本 | 文件 | 适用 |
| --- | --- | --- |
| **Node 版（推荐国内）** | `server.js` | 国内云主机 / 轻量服务器 / 云函数 / 本地验证。零依赖，单文件 |
| Cloudflare Worker 版 | `worker.js` | 有 Cloudflare 账号且能用自定义域名（`*.workers.dev` 在国内直连不稳定） |

两份代码逻辑一致，选一份部署即可。

---

## 方案 1：Node 版部署

**要求**：一台能公网访问的机器，装了 Node.js 14+。

```bash
# 1. 把 proxy/server.js 上传到服务器
# 2. 启动（默认 8080）
PORT=8080 ALLOW_HOSTS=ad.muawink.cc node server.js

# 3. 验证健康检查
curl http://你的服务器:8080/health      # 应返回 ok
```

生产环境建议用 Nginx 反代到 8080 并配 HTTPS，或用 `pm2` / `systemd` 保活：

```bash
pm2 start server.js --name ua-proxy
```

Nginx 参考：

```nginx
server {
    listen 443 ssl;
    server_name proxy.你的域名.com;
    # ssl_certificate ...;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

**最终代理地址**：`https://ua-proxy.go.altare.global/`

---

## 方案 2：Cloudflare Worker 部署

1. Cloudflare Dashboard → **Workers & Pages** → **Create Worker** → 随便起个名字 → **Deploy**。
2. 点 **Edit code**，把 `worker.js` 全文粘贴进去（覆盖默认内容）→ **Save and Deploy**。
3. 可选：Settings → Variables → 添加 `ALLOW_HOSTS`，值为允许代理的域名（逗号分隔）。默认 `ad.muawink.cc`。
4. 若在国内使用，给 Worker 绑定**自己的域名**（Workers → Triggers → Custom Domains），否则 `*.workers.dev` 可能访问不稳。

**最终代理地址**：`https://你的域名/`（或 `https://xxx.workers.dev/`）

---

## 接入前台（关键一步）

代理部署好后，在 `config.json` 里加一个 `proxyBase` 字段：

```json
{
  "target": "https://ad.muawink.cc/index.php/mall/205",
  "proxyBase": "https://ua-proxy.go.altare.global/",
  "enabled": true,
  "title": "网页内嵌预览",
  "description": "下方正在显示由管理后台指定的网页。",
  "updatedAt": "..."
}
```

也可以在管理后台「反向代理地址（可选）」里填，一键发布。

**地址写法**（两种都支持）：

| 写法 | 最终生成的 iframe 地址 |
| --- | --- |
| `https://ua-proxy.go.altare.global/` | `https://ua-proxy.go.altare.global/?url=<编码后的目标网址>` |
| `https://ua-proxy.go.altare.global/p?url={url}` | 把 `{url}` 替换为编码后的目标网址 |

> **留空 = 不启用**，前台直连目标网址，行为与之前完全一致。所以没部署代理时不会把站点弄坏。**当前 `proxyBase` 已填好，代理处于启用状态。**

前台徽章会从「已锁定内嵌」变成「已锁定内嵌 · 代理」，方便确认是否生效。

---

## 验证是否真的解决了

1. 用微信打开前台 → 目标页应正常显示，不再出现「请在浏览器打开」之类的微信环境提示。
2. 在**目标页内部**（iframe 里）打开控制台或在地址栏临时访问代理地址，检查：
   - `navigator.userAgent` → 应为 `Chrome/131.0.0.0`，**不含** `MicroMessenger`
   - `navigator.userAgentData.brands` → 含 `Google Chrome`
   - `typeof window.WeixinJSBridge` → `undefined`
3. 用 curl 直接看代理返回的 HTML：

```bash
curl -s "https://ua-proxy.go.altare.global/?url=https%3A%2F%2Fad.muawink.cc%2Findex.php%2Fmall%2F205" | head -c 600
```

应在 `<head>` 之后立刻看到注入的清洗脚本，且响应头里**没有** `X-Frame-Options` / `Content-Security-Policy`。

4. 目标站服务端日志（若你有权限查看）里，请求的 `User-Agent` 应为 Chrome。

---

## 安全与限制

- **域名白名单**：默认只允许 `ad.muawink.cc`。要代理别的站，改 `ALLOW_HOSTS` 环境变量，不要设成 `*` —— 否则会变成开放代理，被人拿来干别的事。
- **子资源**：代理会改写 HTML 里的 `src` / `href` / `action` / `poster` / `data-src`，让它们也走代理（避免子资源直连泄露真实 UA）。但页面 JS 里**动态拼接**的相对路径请求、WebSocket、部分验证码 / 支付 SDK 可能仍会直接打到目标站，这类场景需要额外适配。
- **Cookie / 登录态**：代理会透传 Cookie 并改写 `Domain` / `Secure`，一般登录态可用；若目标站对来源域名有校验，可能受影响。
- **重定向**：3xx 的 `Location` 会被改写回代理地址，保持内嵌链路不中断。
- **压缩**：代理请求时带 `Accept-Encoding: identity`，避免压缩内容无法注入脚本。
- **缓存**：代理返回 `Cache-Control: no-store`，避免 CDN 缓存把清洗后的页面给错人。
- **不要**把任何 Token 写进 `proxy/` 里的文件或仓库。

---

## 合规提醒

请确保你对被内嵌的页面**有权展示**，且用途符合微信平台及目标站的服务条款。这套代理用于解决「页面在微信里被误判环境导致无法正常显示」的兼容性问题，**不用于**绕过平台风控、诱导分享、规避支付限制等场景。
