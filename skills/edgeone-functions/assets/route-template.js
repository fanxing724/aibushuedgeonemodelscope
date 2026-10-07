// 经典 EdgeOne Pages `functions/` 路由骨架。
// 新式 `edge-functions/`、`cloud-functions/` 或 `node-functions/` 项目应沿用其脚手架导出方式。

export function envStr(env, name) {
  const value = env?.[name];
  return value == null ? '' : String(value).trim();
}

export function envBool(env, name, fallback = false) {
  const value = envStr(env, name).toLowerCase();
  if (!value) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['0', 'false', 'no', 'off'].includes(value)) return false;
  throw new Error(`${name} 必须是 true/false`);
}

export function requireEnv(env, name) {
  const value = envStr(env, name);
  if (!value) throw new Error(`缺少环境变量 ${name}`);
  return value;
}

export const CONFIG_SCHEMA = ['TARGET_BASE_URL', 'ACCESS_TOKENS'];

export function loadConfig(env) {
  return {
    targetBase: requireEnv(env, 'TARGET_BASE_URL').replace(/\/+$/, ''),
    tokens: requireEnv(env, 'ACCESS_TOKENS').split(',').map(s => s.trim()).filter(Boolean),
  };
}

export function originAllowlist(env) {
  return envStr(env, 'ALLOWED_ORIGINS').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
}

export function corsHeaders(request, env) {
  const headers = {
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-api-key',
    'access-control-max-age': '86400',
  };
  const allow = originAllowlist(env);
  const origin = request.headers.get('origin');
  if (allow.includes('*')) headers['access-control-allow-origin'] = '*';
  else if (allow.length) {
    headers.vary = 'Origin';
    if (origin && allow.includes(origin)) headers['access-control-allow-origin'] = origin;
  }
  return headers;
}

function responseHeaders(request, env, extra = {}) {
  return { ...corsHeaders(request, env), 'cache-control': 'no-store', ...extra };
}

export function json(request, env, value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: responseHeaders(request, env, { 'content-type': 'application/json; charset=utf-8' }),
  });
}

export function options(request, env) {
  return new Response(null, { status: 204, headers: corsHeaders(request, env) });
}

export function bearer(request) {
  const value = request.headers.get('authorization') || '';
  return /^bearer\s+/i.test(value) ? value.replace(/^bearer\s+/i, '').trim() : '';
}

export function gate(request, env, cfg) {
  const token = bearer(request) || request.headers.get('x-api-key') || '';
  if (!token) return json(request, env, { error: { message: '需要携带凭据' } }, 401);
  if (!cfg.tokens.includes(token)) return json(request, env, { error: { message: '凭据无效' } }, 403);
  return { authz: 'token' };
}

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return options(request, env);

  const allowed = ['GET', 'POST']; // 按路由实际能力修改，并同步 CORS allow-methods。
  if (!allowed.includes(request.method)) {
    return json(request, env, { error: { message: 'Method Not Allowed' } }, 405);
  }

  let cfg;
  try {
    cfg = loadConfig(env);
  } catch (error) {
    return json(request, env, { error: { message: error.message } }, 500);
  }

  const authed = gate(request, env, cfg);
  if (authed instanceof Response) return authed;

  try {
    return await handle(request, env, cfg, authed);
  } catch {
    return json(request, env, { error: { message: '上游请求或响应处理失败' } }, 502);
  }
}

export async function handle(request, env, cfg) {
  if (request.method === 'GET') {
    return json(request, env, { ok: true, route: new URL(request.url).pathname }, 200);
  }

  const raw = await request.text();
  let payload;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    return json(request, env, { error: { message: '请求体不是有效的 JSON' } }, 400);
  }

  // 目标地址只能来自 cfg。真实代理可将 request.signal 传给 fetch，并透传 upstream.body。
  // const upstream = await fetch(`${cfg.targetBase}/path`, {
  //   method: 'POST', body: raw, signal: request.signal,
  //   headers: { 'content-type': 'application/json' },
  // });
  // const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
  // return new Response(upstream.body, {
  //   status: upstream.status,
  //   headers: responseHeaders(request, env, { 'content-type': contentType }),
  // });

  return json(request, env, { ok: true, targetConfigured: !!cfg.targetBase, echoKeys: Object.keys(payload) }, 200);
}

// 将此函数复制到 functions/health.js 并导出为 onRequest；不要把业务 handler 一起复制过去。
export function onRequestProbe({ request, env }) {
  if (request.method !== 'GET') return json(request, env, { error: { message: 'Method Not Allowed' } }, 405);
  const config = Object.fromEntries(CONFIG_SCHEMA.map(name => [name, !!envStr(env, name)]));
  config.ALLOWED_ORIGINS = originAllowlist(env).length > 0;
  return json(request, env, { ok: true, config }, 200);
}
