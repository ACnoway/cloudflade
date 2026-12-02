const CF_API = 'https://api.cloudflare.com/client/v4';

export const config = {
  path: '/proxy/*',
};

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
