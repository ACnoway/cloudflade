# 🔀 Serverless 与反向代理部署方案（解决 CORS）

由于 Cloudflare 官方接口 `https://api.cloudflare.com/client/v4` 不允许浏览器直接跨域请求，直接打开本地 `cloudflade.html`（`file://` 协议下 `origin` 为 `'null'`）或将其部署到静态域名直连官方接口时，浏览器会拦截预检请求并报错：

> `Access to fetch at 'https://api.cloudflare.com/client/v4/user/tokens/verify' from origin 'null' has been blocked by CORS policy`

除了单独部署 [worker.js](./worker.js) 之外，还可以采用以下 **Serverless 同源代理** 或 **反向代理** 方案。只要让面板页面与 `/proxy` 接口处于**同一域名与端口（同源）**，浏览器就不会触发 CORS 拦截。

---

## 前置步骤：修改面板 API 地址

打开 [cloudflade.html](./cloudflade.html)，找到第 594 行左右的 `CF` 常量：

```javascript
//! 将这里修改为自己的cf worker地址
const CF = 'https://api.cloudflare.com/client/v4';
```

- **同源部署（推荐，本文所有同源方案均适用）**：直接改为相对路径：

  ```javascript
  const CF = '/proxy';
  ```

- **独立域名部署代理**：改为你的代理完整地址：

  ```javascript
  const CF = 'https://your-proxy.example.com/proxy';
  ```

> **提示**：如果你将 `cloudflade.html` 改名为 `index.html`（或托管平台默认访问首页），访问根路径 `/` 即可直接打开面板。

---

## 一、Serverless 同源代理方案

将静态页面与代理函数放在同一个项目中部署，页面通过 `/proxy/...` 请求同源接口，无需额外申请 Worker 域名。

### 1. Cloudflare Pages Functions

适合直接将本仓库部署到 Cloudflare Pages 的场景，仓库已内置 [functions/proxy/[[path]].js](./functions/proxy/[[path]].js) 与一键脚本，可零配置实现同源代理。

> **注意**：Cloudflare 控制台网页里的「Direct Upload（拖拽上传文件夹）」仅支持纯静态文件，**不会执行 `functions/` 目录**。请使用下方的一键脚本或 GitHub 关联部署。

#### 方式 A：使用内置一键部署脚本（本地运行，需 Node.js 18+）

```bash
# macOS / Linux / Git Bash
./deploy-pages.sh

# Windows PowerShell
powershell -ExecutionPolicy Bypass -File .\deploy-pages.ps1

# 或直接调用（支持 --name <项目名>、--branch <分支>、--yes）
node deploy-pages.mjs
```

脚本会自动将 `cloudflade.html` 中的 `CF` 替换为 `'/proxy'` 并输出到临时 `dist/index.html`，自动登录 Wrangler、创建 Pages 项目并连同 `functions/proxy/[[path]].js` 一并部署。

#### 方式 B：关联 GitHub 仓库自动部署（零命令行）

1. 在 Cloudflare 控制台选择 **Workers & Pages → Create → Pages → Connect to Git**，关联你的仓库。
2. 构建配置如下：
   - **Build command**：`node deploy-pages.mjs --build`
   - **Build output directory**：`dist`
3. 保存并部署即可（内置脚本会在构建阶段生成 `dist/index.html`，无需手动修改 `cloudflade.html`）。

<details>
<summary>附：内置 functions/proxy/[[path]].js 代码</summary>

```javascript
const CF_API = 'https://api.cloudflare.com/client/v4';

export async function onRequest(context) {
  const { request, params } = context;
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const segments = Array.isArray(params.path) ? params.path : (params.path ? [params.path] : []);
  const cfPath = segments.length ? '/' + segments.join('/') : '/';
  const cfUrl = CF_API + cfPath + url.search;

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
    },
  });
}
```

</details>

---

### 2. Vercel Serverless Function

1. 新建 `api/proxy/[...path].js`：

```javascript
const CF_API = 'https://api.cloudflare.com/client/v4';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const rawPath = req.query.path;
  const segments = Array.isArray(rawPath) ? rawPath : (rawPath ? [rawPath] : []);
  const cfPath = segments.length ? '/' + segments.join('/') : '/';

  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query)) {
    if (k === 'path') continue;
    if (Array.isArray(v)) v.forEach(item => query.append(k, item));
    else if (v !== undefined) query.append(k, String(v));
  }
  const qs = query.toString();
  const cfUrl = CF_API + cfPath + (qs ? `?${qs}` : '');

  const headers = {};
  for (const key of ['content-type', 'authorization', 'x-auth-email', 'x-auth-key']) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }

  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const body = hasBody && req.body !== undefined
    ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body))
    : undefined;

  const resp = await fetch(cfUrl, { method: req.method, headers, body });
  const text = await resp.text();

  res.status(resp.status);
  res.setHeader('content-type', resp.headers.get('content-type') || 'application/json');
  return res.send(text);
}
```

2. 在项目根目录新建 `vercel.json`，将 `/proxy/*` 路由到函数，并把首页指向 `cloudflade.html`：

```json
{
  "rewrites": [
    { "source": "/", "destination": "/cloudflade.html" },
    { "source": "/proxy/:path*", "destination": "/api/proxy/:path*" }
  ]
}
```

3. 将 `cloudflade.html` 中的 `CF` 修改为 `'/proxy'` 后部署到 Vercel。

---

### 3. Netlify Functions

1. 新建 `netlify/functions/proxy.js`：

```javascript
const CF_API = 'https://api.cloudflare.com/client/v4';

export default async (request) => {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const cfPath = url.pathname.replace(/^\/proxy/, '') || '/';
  const cfUrl = CF_API + cfPath + url.search;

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
    },
  });
};
```

2. 在项目根目录新建 `netlify.toml`：

```toml
[[redirects]]
  from = "/"
  to = "/cloudflade.html"
  status = 200

[[redirects]]
  from = "/proxy/*"
  to = "/.netlify/functions/proxy"
  status = 200
```

3. 将 `cloudflade.html` 中的 `CF` 修改为 `'/proxy'` 后部署到 Netlify。

---

## 二、反向代理方案（自有服务器 / VPS / NAS / 本地）

如果你已有服务器、NAS，或只想在本地运行，可以通过反向代理同时提供静态页面与 `/proxy/` 转发，彻底绕开跨域限制。

### 1. Nginx

将 `cloudflade.html` 放到站点目录（例如 `/var/www/cloudflade/`），配置如下：

```nginx
server {
    listen 443 ssl http2;
    server_name dns.your-domain.com;

    # ssl_certificate ...;
    # ssl_certificate_key ...;

    root /var/www/cloudflade;
    index cloudflade.html;

    location / {
        try_files $uri $uri/ /cloudflade.html;
    }

    location /proxy/ {
        proxy_pass https://api.cloudflare.com/client/v4/;
        proxy_ssl_server_name on;
        proxy_set_header Host api.cloudflare.com;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_buffering off;
    }
}
```

将 `cloudflade.html` 中的 `CF` 修改为 `'/proxy'` 即可。

> **说明**：`proxy_pass` 末尾的 `/` 与 `location /proxy/` 配合，会自动把 `/proxy/user/tokens/verify` 映射为 `/client/v4/user/tokens/verify`。如果面板和代理不在同一域名下，还需在 `location /proxy/` 中补充 `Access-Control-Allow-Origin` 等 CORS 响应头并处理 `OPTIONS` 请求。

---

### 2. Caddy

`Caddyfile` 配置更加简洁（自带自动 HTTPS）：

```caddyfile
dns.your-domain.com {
    root * /var/www/cloudflade

    handle_path /proxy/* {
        rewrite * /client/v4{uri}
        reverse_proxy https://api.cloudflare.com {
            header_up Host api.cloudflare.com
        }
    }

    handle {
        try_files {path} /cloudflade.html
        file_server
    }
}
```

同样将 `cloudflade.html` 中的 `CF` 修改为 `'/proxy'`。

---

### 3. 本地轻量代理（Node.js，免服务器自用）

如果只是想在自己电脑上运行、不想直接以 `file://` 打开（避免 `origin 'null'`），又不想部署任何线上服务，可以直接用 Node.js 内置模块启动一个本地同源服务（无需 `npm install`）：

在项目目录新建 `local-proxy.mjs`（需 Node.js 18+）：

```javascript
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8787;
const CF_API = 'https://api.cloudflare.com/client/v4';
const HTML_PATH = path.resolve('cloudflade.html');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  // 1. 静态提供面板，并在内存中将 CF 地址替换为同源 '/proxy'
  if (url.pathname === '/' || url.pathname === '/cloudflade.html') {
    const html = fs.readFileSync(HTML_PATH, 'utf8').replace(
      "const CF = 'https://api.cloudflare.com/client/v4';",
      "const CF = '/proxy';"
    );
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  // 2. 反向代理 /proxy/* 到 Cloudflare 官方 API
  if (url.pathname === '/proxy' || url.pathname.startsWith('/proxy/')) {
    const cfPath = url.pathname.slice('/proxy'.length) || '/';
    const cfUrl = CF_API + cfPath + url.search;

    const headers = {};
    for (const key of ['content-type', 'authorization', 'x-auth-email', 'x-auth-key']) {
      if (req.headers[key]) headers[key] = req.headers[key];
    }

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = !['GET', 'HEAD'].includes(req.method) && chunks.length
      ? Buffer.concat(chunks)
      : undefined;

    const resp = await fetch(cfUrl, { method: req.method, headers, body });
    const buf = Buffer.from(await resp.arrayBuffer());

    res.writeHead(resp.status, {
      'content-type': resp.headers.get('content-type') || 'application/json',
    });
    return res.end(buf);
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`CF DNS Panel 已启动: http://127.0.0.1:${PORT}`);
});
```

运行后在浏览器打开 `http://127.0.0.1:8787` 即可使用（甚至无需手动改 `cloudflade.html`）：

```bash
node local-proxy.mjs
```

---

## ⚠️ 安全提醒

1. **严禁使用来历不明的第三方公共 CORS 代理**：所有接口请求都会携带你的 Cloudflare `API Token` 或 `Global API Key`，经过第三方中转服务器等同于直接暴露账户最高权限凭证。
2. **公网部署请注意访问控制**：如果代理允许跨站请求（非同源），请参照 [worker.js](./worker.js) 限制允许的 `Origin`，或为面板站点开启 Cloudflare Access 等身份验证保护。
