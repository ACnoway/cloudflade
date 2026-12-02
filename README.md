# ☁️ CF DNS Panel

一个无后端、零依赖的 Cloudflare DNS 管理面板，单 HTML 文件即可部署。

[![License](https://img.shields.io/badge/license-WTFPL-brightgreen)](https://img.shields.io/badge/license-WTFPL-brightgreen) [![Platform](https://img.shields.io/badge/platform-Cloudflare%20Workers-orange)](https://img.shields.io/badge/platform-Cloudflare%20Workers-orange) [![Type](https://img.shields.io/badge/type-Single%20HTML%20File-blue)](https://img.shields.io/badge/type-Single%20HTML%20File-blue)

---

## ✨ 功能特性

- 🗂 **Zone 管理** — 列出账户下所有域名，一键切换
- 📋 **DNS 记录管理** — 支持 A、AAAA、CNAME、MX、TXT、NS、SRV、CAA、PTR 等类型
- ➕ **新增 / 编辑 / 删除** DNS 记录，动态表单随类型自动切换字段
- 💬 **备注支持** — 为每条记录添加备注说明，便于管理识别
- 📤 **导出记录** — 一键导出域名完整解析记录，支持 BIND、CSV 和 JSON 格式
- 🔐 **双认证方式** — API Token（推荐）或 Global API Key + 邮箱
- 📱 **响应式布局** — 桌面与移动端均可使用
- 🚫 **彻底零依赖** — 内联 SVG 图标，无任何外部 CDN 依赖，无需 Node.js / npm / 构建工具

---

## 🚀 快速开始

### 方式一：一键部署到 Serverless 平台（推荐，免手动配代理）

点击下方任意平台按钮，自动克隆仓库并完成构建与同源 `/proxy` 接口部署（无需手动修改 `cloudflade.html`）：

| 平台 | 一键部署 | 说明 |
| ---- | -------- | ---- |
| **Cloudflare** | [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ACnoway/cloudflade) | 基于 `wrangler.toml` 部署 Workers 静态资产 + `worker.js` 同源代理 |
| **Vercel** | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FACnoway%2Fcloudflade&project-name=cloudflade&repository-name=cloudflade) | 基于 `vercel.json` + [api/proxy.js](./api/proxy.js) 同源代理 |
| **Netlify** | [![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/ACnoway/cloudflade) | 基于 `netlify.toml` + [netlify/functions/proxy.js](./netlify/functions/proxy.js) 同源代理 |

### 方式二：Cloudflare Pages 本地一键脚本

仓库也内置了 [functions/proxy/[[path]].js](./functions/proxy/[[path]].js) 与本地一键部署脚本（需 Node.js 18+）：

```bash
# macOS / Linux / Git Bash
./deploy-pages.sh

# Windows PowerShell
powershell -ExecutionPolicy Bypass -File .\deploy-pages.ps1

# 或直接运行跨平台入口（支持 --name 项目名 / --yes 跳过确认）
node deploy-pages.mjs
```

脚本会自动生成同源版 `dist/index.html`（不改动仓库内 `cloudflade.html`）、引导登录 Cloudflare、自动创建 Pages 项目并完成部署。

---

### 方式三：手动部署 Worker 代理 + 静态页面

#### 1. 部署 Worker 代理（解决 CORS）

由于 `api.cloudflare.com` 不允许第三方域名跨域请求，需要先部署一个 Cloudflare Worker 作为代理。

> **其他替代方案：** 如果不想单独部署 Worker，也可使用 **Serverless 同源代理**（Cloudflare Pages Functions / Vercel / Netlify）或 **反向代理**（Nginx / Caddy / 本地 Node.js 代理），详见 [PROXY_GUIDE.md](./PROXY_GUIDE.md)。

**Worker 代码：**

```javascript
const CF_API = 'https://api.cloudflare.com/client/v4';

// 可选：限制允许访问的面板域名，留空则允许所有来源（*）
// const ALLOWED_ORIGIN = 'https://your-panel-domain.com';
const ALLOWED_ORIGIN = undefined;

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const reqOrigin = request.headers.get('Origin');

    // 配置了 ALLOWED_ORIGIN 时，直接拦截不匹配的跨站来源
    if (ALLOWED_ORIGIN && reqOrigin && reqOrigin !== ALLOWED_ORIGIN) {
      return new Response('Forbidden', { status: 403 });
    }

    const allowOrigin = ALLOWED_ORIGIN || reqOrigin || '*';

    // 处理 OPTIONS 预检请求
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(allowOrigin),
      });
    }

    // 仅处理 /proxy 与 /proxy/* 路径
    if (url.pathname !== '/proxy' && !url.pathname.startsWith('/proxy/')) {
      return new Response('Not Found', { status: 404 });
    }

    const cfPath = url.pathname.slice('/proxy'.length) || '/';
    const cfUrl = CF_API + cfPath + url.search;

    // 转发必要的请求头
    const headers = new Headers();
    for (const key of ['content-type', 'authorization', 'x-auth-email', 'x-auth-key']) {
      const val = request.headers.get(key);
      if (val) headers.set(key, val);
    }

    const resp = await fetch(cfUrl, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    });

    return new Response(resp.body, {
      status: resp.status,
      headers: {
        'content-type': resp.headers.get('content-type') || 'application/json',
        ...corsHeaders(allowOrigin),
      },
    });
  },
};

function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Auth-Email, X-Auth-Key',
    'Access-Control-Max-Age': '86400',
  };
  if (origin !== '*') headers['Vary'] = 'Origin';
  return headers;
}
```

> **安全提示：** `ALLOWED_ORIGIN` 默认注释掉，此时 Worker 会将请求来源的 `Origin` 原样回显，等效于允许所有来源。如果你的面板部署在固定域名，建议取消注释并填写该域名，防止 API Token 被其他网站滥用。

**部署步骤：**

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → Workers & Pages → Create
2. 粘贴上方代码（如需限制来源，取消注释 `ALLOWED_ORIGIN` 并填写面板域名）
3. 部署后，在 Worker 设置中绑定 **Custom Domain**（不要用 Routes）
4. 记下 Worker 地址，例如 `https://cf-proxy.your-domain.com`

#### 2. 修改面板配置

打开 `cloudflade.html`，找到以下常量：

```javascript
const CF = 'https://api.cloudflare.com/client/v4'; // 改为你的 Worker 地址
```
修改为

```javascript
// 改为 https://你的 Worker 地址/proxy
const CF = 'https://cf-proxy.your-domain.com/proxy';
```

#### 3. 部署面板

将 `cloudflade.html` 部署到任意静态托管服务：

| 平台               | 方式                    |
| ---------------- | --------------------- |
| Cloudflare Pages | 直接上传单文件（可配合 Pages Functions 同源代理，见 [PROXY_GUIDE.md](./PROXY_GUIDE.md)） |
| GitHub Pages     | 推送到仓库                 |
| Vercel           | 拖拽部署（可配合 Serverless Function 同源代理，见 [PROXY_GUIDE.md](./PROXY_GUIDE.md)） |
| 本地               | 配合本地代理服务访问（见 [PROXY_GUIDE.md](./PROXY_GUIDE.md)） |

---

## 🔑 认证方式

打开面板后，在右上角设置中填写认证信息：

**方式一：API Token（推荐）**

- 前往 [API Tokens](https://dash.cloudflare.com/profile/api-tokens) 创建 Token
- 权限：`Zone:DNS:Edit` + `Zone:Zone:Read`
- 填入 Token 即可，无需邮箱

**方式二：Global API Key**

- 前往 [API Keys](https://dash.cloudflare.com/profile/api-tokens) 获取 Global API Key
- 同时填写账户邮箱

---

## 📝 使用说明

### 添加 / 编辑记录

- 支持动态表单，根据记录类型自动切换必填字段
- 所有记录类型均可添加**备注**，便于标注用途（如「生产环境」「测试 CDN」等）
- 支持 Cloudflare 代理开关（橙云 / 灰云），并可在记录列表中直接点击切换代理状态
- TTL 可选自动或自定义（60 ~ 86400 秒）

### 导出记录

点击「导出」下拉菜单，可将当前域名的所有 DNS 记录导出为以下格式：

- **BIND 格式**：Cloudflare默认导出格式，兼容 BIND / PowerDNS 等 DNS 服务器，可直接用于迁移或备份
- **CSV 格式**：表格格式，包含类型、名称、内容、TTL、优先级、代理状态、备注等字段，适合用 Excel / Numbers 查看
- **JSON 格式**：保留 Cloudflare API 原始数据结构，适合程序化处理或完整备份

---

## ⚠️ 已知限制

- **编辑记录时不可修改记录类型** — 这是 Cloudflare API 的限制，如需更改类型，请删除后重新创建
- Worker Routes 方式需要 DNS 记录开启橙云代理，建议使用 **Custom Domain** 绑定

---

## 📁 项目结构

```
.
├── cloudflade.html               # 面板主体，全部代码
├── worker.js                     # Cloudflare Worker 代理（兼 Workers 静态资产入口）
├── wrangler.toml                 # Cloudflare 一键部署配置
├── package.json                  # 构建脚本入口（npm run build）
├── functions/proxy/[[path]].js   # Cloudflare Pages 同源代理 Function
├── deploy-pages.mjs              # 通用构建 & Pages 一键部署主脚本
├── deploy-pages.sh               # Linux / macOS 一键部署入口
├── deploy-pages.ps1              # Windows PowerShell 一键部署入口
├── vercel.json                   # Vercel 一键部署配置
├── api/proxy.js                  # Vercel Serverless Function 代理
├── netlify.toml                  # Netlify 一键部署配置
├── netlify/functions/proxy.js    # Netlify Functions v2 代理
└── PROXY_GUIDE.md                # Serverless 与反向代理部署方案
```

---

## 🖼️ 预览

![login.png](./img/login.png)

![main.png](./img/main.png)

![dns.png](./img/dns.png)

---

## 📄 License

```
            DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
                    Version 2, December 2004

 Copyright (C) 2004 Sam Hocevar <sam@hocevar.net>

 Everyone is permitted to copy and distribute verbatim or modified
 copies of this license document, and changing it is allowed as long
 as the name is changed.

            DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
   TERMS AND CONDITIONS FOR COPYING, DISTRIBUTION AND MODIFICATION

  0. You just DO WHAT THE FUCK YOU WANT TO.
```

[WTFPL](http://www.wtfpl.net/) — 随便用，随便改，随便分发。
