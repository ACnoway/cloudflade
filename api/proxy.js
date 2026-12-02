const CF_API = 'https://api.cloudflare.com/client/v4';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const rawPath = req.query.__cf_path;
  const pathStr = Array.isArray(rawPath) ? rawPath.join('/') : (rawPath ? String(rawPath) : '');
  const cleanPath = pathStr.replace(/^\/+/, '');
  const cfPath = cleanPath ? `/${cleanPath}` : '/';

  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query)) {
    if (k === '__cf_path') continue;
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
  const body = hasBody && req.body !== undefined && req.body !== ''
    ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body))
    : undefined;

  const resp = await fetch(cfUrl, { method: req.method, headers, body });
  const text = await resp.text();

  res.status(resp.status);
  res.setHeader('content-type', resp.headers.get('content-type') || 'application/json');
  return res.send(text);
}
