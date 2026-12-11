# 可配置网页内嵌站点（GitHub Pages 版）

> 需要手把手的逐步操作？请看 [操作指南.md](./操作指南.md)：创建仓库、上传文件、开启 Pages、创建 Token、修改目标网址与排错，都有逐项说明。

一个**纯静态**的「网页套网页」站点：访客打开你的网址后，**目标网页直接显示在你自己的页面内部**（iframe 内嵌），顶部保留你自己的工具栏；后台可以随时更换这个目标地址，改完对所有访客生效。整个项目可以直接上传到 GitHub，不需要买服务器。

```
访客打开 index.html
      ↓ 读取
  config.json  ←── 后台 admin.html 通过 GitHub API 改写
      ↓ 按 mode 分发
  ├─ mode = "embed"    页面内 iframe 显示目标网页（默认）
  └─ mode = "redirect" 倒计时后整页跳转（兜底）
```

## ⚠️ 先看这个：不是所有网站都能被内嵌

浏览器允许用 `<iframe>` 把别的网页装进自己的页面，但**目标网站可以拒绝**。绝大多数主流站点（GitHub、Google、百度、淘宝、微信、知乎、B 站等）会返回 `X-Frame-Options: DENY/SAMEORIGIN` 或 CSP `frame-ancestors`，浏览器此时只会显示空白或「拒绝连接」。

这是**对方网站的安全策略，纯前端无法绕过**（想绕过只能自建服务端反向代理，那就不是 GitHub Pages 静态方案了）。

因此本项目提供两层兜底：

| 手段 | 说明 |
| --- | --- |
| 前台「新窗口打开」按钮 | 内嵌失败时，访客一键在新标签页打开目标 |
| 前台「整页跳转」按钮 | 一键切到 `?mode=redirect`，倒计时后整页跳走 |
| 后台「打开方式」下拉 | 把 `mode` 改成 `redirect`，永久改回整页跳转 |

**通常可以内嵌的**：`example.com`、你自己部署的静态页、没有设置嵌入限制的文档站/内部系统。
**一定不能内嵌的**：绝大多数需要登录或含支付/账号的网站。

> 当前 `config.json` 的默认目标为 `https://example.com`，它没有嵌入限制，用来验证功能是否正常。

## 为什么这样设计

GitHub Pages **只能托管静态文件**，跑不了 Node.js / PHP / 数据库这类传统后端。所以这里把 GitHub 仓库本身当作「后端」：

| 角色 | 文件 | 作用 |
| --- | --- | --- |
| 数据库 | `config.json` | 存放目标网址、打开方式、开关等配置 |
| 管理后台 | `admin.html` | 可视化编辑，通过 GitHub REST API 提交更改 |
| 前台 | `index.html` | 读取配置，内嵌或跳转到目标网页 |

好处：零成本、零运维、自带版本历史（每次改地址都是一条 commit，随时可回滚），而且天然适配 GitHub Pages。

## 文件结构

```
redirect-site/
├── index.html          # 前台：内嵌容器 + 跳转兜底页
├── admin.html          # 后台：可视化管理页
├── config.json         # 配置：目标网址与打开方式就在这里
├── assets/
│   ├── style.css       # 共用样式
│   ├── app.js          # 前台内嵌 / 跳转逻辑
│   └── admin.js        # 后台 + GitHub API 逻辑
├── README.md
├── 操作指南.md
├── .gitignore
└── LICENSE
```

## 快速开始（3 步）

### 1. 把文件上传到 GitHub 仓库

新建仓库（例如叫 `redirect-site`，选 **Public**），然后二选一：

- **网页上传**：在仓库首页点 `Add file` → `Upload files`，把本目录里的**全部文件**（含 `assets` 文件夹）拖进去 → `Commit changes`。
- **命令行**：在本目录执行

  ```bash
  git init
  git add .
  git commit -m "init: embed portal site"
  git branch -M main
  git remote add origin https://github.com/你的用户名/redirect-site.git
  git push -u origin main
  ```

> 本项目已在本地初始化好 Git 仓库并做过首次提交，你只需要配置 remote 再 push 即可。

### 2. 开启 GitHub Pages

仓库 → `Settings` → 左侧 `Pages` → `Build and deployment` 里 Source 选 **Deploy from a branch**，分支选 `main`、目录选 `/(root)` → `Save`。

等 1–2 分钟，访问地址为：

- 前台：`https://你的用户名.github.io/redirect-site/`
- 后台：`https://你的用户名.github.io/redirect-site/admin.html`

### 3. 修改目标网址

下面三种方式任选其一。

---

## 三种修改目标网址的方式

| 方式 | 适合场景 | 是否需要 Token |
| --- | --- | --- |
| A. 直接编辑 `config.json` | 偶尔改一次、最省事 | 不需要 |
| B. 后台一键发布 | 经常改、想要可视化界面 | 需要 |
| C. 后台生成后手动复制/下载 | 不想给 Token | 不需要 |

### 方式 A：直接在 GitHub 网页改（零配置）

打开仓库里的 `config.json` → 点右上角铅笔图标 → 改 `target` 的值 → `Commit changes`。等 GitHub Pages 重新部署即可生效。

```json
{
  "target": "https://你想显示的网站.com",
  "mode": "embed",
  "enabled": true,
  "delay": 3,
  "title": "网页内嵌预览",
  "description": "下方正在显示由管理后台指定的网页。",
  "updatedAt": "2026-12-11T03:40:00.000Z"
}
```

若该网站不允许被嵌入，把 `"mode": "embed"` 改成 `"mode": "redirect"`。

### 方式 B：管理后台一键发布（推荐）

**先创建 Token（只做一次）：**

1. 右上角头像 → `Settings` → 左侧最底下 `Developer settings` → `Personal access tokens` → `Fine-grained tokens` → `Generate new token`。
2. `Token name` 随便填，例如 `embed-admin`；`Expiration` 建议 90 天。
3. `Repository access` 选 **Only select repositories**，只勾选你这个仓库（重要，别给全部仓库权限）。
4. `Permissions` → `Repository permissions` → 找到 **Contents**，设为 **Read and write**。
5. `Generate token` → **立刻复制**（页面关掉后就看不到完整值了）。

**然后在后台发布：**

1. 打开 `https://你的用户名.github.io/redirect-site/admin.html`。
2. 在「显示设置」里填目标网址，并用「打开方式」下拉选择**页面内嵌**或**整页跳转**。
3. 在「一键发布」里填用户名、仓库名、分支、配置文件路径、刚复制的 Token。
4. 点 **测试连接 / 重新读取** 验证一下，再点 **保存并发布**。
5. 成功后等 1–2 分钟，前台就会显示新目标。

后台会先在 GitHub 上读取当前文件的 `sha` 再提交，因此不会覆盖别人同时做的修改；每次发布都会生成一条 commit，可在仓库 `Commits` 里查看和回滚。

### 方式 C：手动复制 / 下载

后台切到「手动复制 / 下载」标签 → 点 **生成配置内容** → **复制** 或 **下载 config.json** → 到 GitHub 仓库里替换原文件并提交。

---

## config.json 字段说明

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `target` | string | **目标网址**，必须带 `http://` 或 `https://`；其他协议会被拒绝 |
| `mode` | string | `embed` = 页面内嵌（默认）；`redirect` = 整页跳转 |
| `enabled` | boolean | `false` 时前台显示「显示已暂停」，不加载目标网页 |
| `delay` | number | 倒计时秒数，0–30；**仅 `redirect` 模式生效** |
| `title` | string | 内嵌模式显示在顶部工具栏；跳转模式显示为大标题 |
| `description` | string | 提示文案（跳转模式显示为副标题） |
| `updatedAt` | string | 更新时间，后台发布时自动写入 |

**URL 参数（临时覆盖配置，方便测试 / 救急）**

| 参数 | 作用 |
| --- | --- |
| `?mode=embed` | 强制页面内嵌 |
| `?mode=redirect` | 强制整页跳转 |
| `?nojump=1` | 仅跳转模式：暂停倒计时，方便调试 |

---

## 常见问题

**内嵌后是空白 / 显示「拒绝连接」？** 目标网站禁止被 iframe 嵌入。点前台「新窗口打开」，或把 `mode` 改成 `redirect`。这不是本项目或 GitHub Pages 的故障。

**改完没生效？** GitHub Pages 有 CDN 缓存，通常 1–2 分钟，最多约 10 分钟。可以强制刷新（`Ctrl + F5`），或在地址后加 `?v=2` 之类的随机参数。前台读取配置时已带 `no-store` 和随机参数来避开浏览器缓存。

**想在本地预览？** 不要直接双击 `index.html`（`file://` 协议下浏览器会拦截读取 JSON）。在项目目录起一个静态服务器：

```bash
python -m http.server 8000
# 然后打开 http://localhost:8000/ 和 http://localhost:8000/admin.html
```

**目标网址是 http（非 https）会怎样？** GitHub Pages 是 https 页面，浏览器会以「混合内容」为由拦截 http 的 iframe。请尽量使用 https 目标。

**部署在子目录 / `docs` 文件夹？** 在后台把「配置文件路径」改成实际相对仓库根目录的路径，例如 `docs/config.json`。前台读取的是与 `index.html` 同目录的 `config.json`，二者保持一致即可。

**仓库能不能设为私有？** 公开账号的私有仓库无法使用 GitHub Pages（需 Pro/Team/Enterprise）。要公开访问请保持 Public——这不会影响安全，因为 Token 不放在仓库里，别人打开后台页面也无法修改你的仓库。

**Token 安全吗？** 只保存在你当前浏览器的 localStorage（勾选「记住设置」时），不会写进任何仓库文件；建议用 fine-grained token 并只授权单个仓库的 Contents 权限。公用电脑上不要勾选「记住」，用完可在浏览器清除站点数据。Token 泄露时立刻到 GitHub Settings 里 Revoke。

**确实需要真正的服务器 / 数据库后端？** 那就把 `config.json` 换成一个接口（如 Vercel Serverless、Cloudflare Workers、或 WorkBuddy 云服务），后台改成调用该接口写库，前台改成读接口。若目标是「嵌入任意第三方网站」，还需要自建反向代理剥离 `X-Frame-Options` 响应头——这已超出静态托管的范围。

---

## 安全须知

- **绝对不要**把 Personal Access Token 写进 `config.json`、README、commit message 或任何会被提交到仓库的文件。
- 若不小心提交了 Token，立即在 GitHub 上 Revoke 并重新生成。
- 前台对 `target` 做了协议白名单校验，只接受 `http` / `https`，避免 `javascript:` 之类的注入。
- iframe 使用了 `sandbox`（不含 `allow-top-navigation`），可防止被嵌入页面把你的整站导航劫持走；外链均带 `rel="noopener noreferrer"`。

## 许可

MIT License，可自由修改和使用。
