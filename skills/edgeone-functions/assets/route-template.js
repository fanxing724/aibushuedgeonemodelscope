// EdgeOne Pages Functions 起手骨架 —— 复制到 functions/<你的路径>.js 后裁剪。
// 只用标准 Web API,因此能在 Node 18+ 里直接 import 测试。
// 无硬编码默认值:所有随部署而变的项都从 env 读,缺失即 500。

// ---------- 配置 ----------

// env 优先 context.env;globalThis 兜底是因为国际版注入路径未被证实,两处都不落到就是没配。
export function envStr(env, name) {
  const v = env && env[name];
  if (v) return String(v).trim();
  const g = typeof globalThis !== 'undefined' ? globalThis[name] : undefined;
  if (typeof g !== 'undefined' && g) return String(g).trim();
  return '';
}

export function requireEnv(env, name) {
  const v = envStr(env, name);
  if (!v) throw new Error(`缺少环境变量 ${name}`);
  return v;
}

// 本函数需要哪些变量,集中在这里声明一次,探针路由和错误信息都复用它。
export const CONFIG_SCHEMA = ['TARGET_BASE_URL'];

export function loadConfig(env) {
  return {
    targetBase: requireEnv(env, 'TARGET_BASE_URL').replace(/\/+$/, ''),
    // timeoutsMs: Number(envStr(env, 'TIMEOUT_MS')) || undefined,
  };
}

// ---------- 响应 ----------

// 无 middleware,CORS 每个路由文件各一份。allow-headers 必须覆盖本路由实际接受的头。
export function originAllowlist(env) {
  return envStr(env, 'ALLOWED_ORIGINS').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
}

export function corsHeaders(request, env) {
  const h = {
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-api-key',
    'access-control-max-age': '86400',
  };
  const list = originAllowlist(env);
  const origin = request.headers.get('origin');
  if (!list.length) h['access-control-allow-origin'] = '*';       // 默认开放:确认这是你要的语义再上线
  else if (origin && (list.includes('*') || list.includes(origin))) {
    h['access-control-allow-origin'] = origin;
    h['vary'] = 'origin';                                          // 回显 origin 必带 Vary
  }
  return h;
}

function withBase(request, env, extra) {
  return Object.assign(corsHeaders(request, env), { 'cache-control': 'no-store' }, extra);
}

export function json(request, env, obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: withBase(request, env, { 'content-type': 'application/json; charset=utf-8' }),
  });
}

export function text(request, env, body, status) {
  return new Response(body, {
    status,
    headers: withBase(request, env, { 'content-type': 'text/plain; charset=utf-8' }),
  });
}

// ---------- 准入 ----------

export function bearer(request) {
  const auth = request.headers.get('authorization') || '';
  return /^bearer\s+/i.test(auth) ? auth.replace(/^bearer\s+/i, '').trim() : '';
}

// ACCESS_TOKENS 为逗号分隔白名单;未配置表示本路由不启用鉴权(显式选择,不是默认放行)。
export function gate(request, env) {
  const required = envStr(env, 'ACCESS_TOKENS');
  if (!required) return { authz: 'open' };
  const tok = bearer(request) || request.headers.get('x-api-key') || '';
  if (!tok) return json(request, env, { error: { message: '需要携带凭据' } }, 401);
  if (!required.split(',').map(s => s.trim()).filter(Boolean).includes(tok)) {
    return json(request, env, { error: { message: '凭据无效' } }, 403);
  }
  return { authz: 'token' };
}

// ---------- 入口 ----------

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request, env) });

  const ALLOWED = ['GET', 'POST'];                                 // ← 按本路由实际支持的方法改
  if (!ALLOWED.includes(request.method)) {
    return json(request, env, { error: { message: 'Method Not Allowed' } }, 405);
  }

  let cfg;
  try { cfg = loadConfig(env); }
  catch (e) { return json(request, env, { error: { message: e.message } }, 500); }   // 配置缺失早失败,不带病出站

  const authed = gate(request, env);
  if (authed instanceof Response) return authed;

  try {
    return await handle(request, env, cfg, authed);
  } catch (e) {
    // 不回显 e.stack / 内部 URL / env
    return json(request, env, { error: { message: '处理失败:' + (e && e.message ? e.message : 'unknown') } }, 502);
  }
}

// ---------- 业务 ----------

export async function handle(request, env, cfg /* , authed */) {
  if (request.method === 'GET') {
    return json(request, env, { ok: true, route: new URL(request.url).pathname }, 200);
  }

  // 读 body:校验用 parse,转发用原始字符串(避免 parse→stringify 丢字段)
  const raw = await request.text();
  let payload;
  try { payload = JSON.parse(raw || '{}'); }
  catch { return json(request, env, { error: { message: '请求体不是有效的 JSON' } }, 400); }

  // 出站示例。目标地址只来自 cfg(env),绝不来自 payload —— 否则是 SSRF。
  // const upstream = await fetch(`${cfg.targetBase}/path`, { method: 'POST', body: raw, headers: { 'content-type': 'application/json' } });
  // const ct = upstream.headers.get('content-type');
  // return new Response(upstream.body, { status: upstream.status, headers: withBase(request, env, ct ? { 'content-type': ct } : {}) });

  return json(request, env, { ok: true, echoKeys: Object.keys(payload) }, 200);
}

// ---------- 配置探针(排障用) ----------
// 复制到 functions/health.js,改成 `export default onRequestProbe`。
// 免鉴权、只返回布尔与变量名,**永不回显变量值**。
export function onRequestProbe(context) {
  const { request, env } = context;
  const config = {};
  for (const name of CONFIG_SCHEMA) config[name] = !!envStr(env, name);
  config.ALLOWED_ORIGINS = originAllowlist(env).length;
  return new Response(JSON.stringify({ ok: true, config }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export default onRequest;
