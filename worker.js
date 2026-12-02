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
