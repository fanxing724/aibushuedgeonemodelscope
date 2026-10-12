/**
 * EdgeOne Pages 经典 functions/ 安全代理骨架（Edge Runtime，纯 ESM，标准 Web API）
 *
 * 本文件可直接复制为路由，也可把 helper 拆进 functions/_lib/*.js（_ 前缀不注册路由）。
 * 相对导入深度：functions/api/x.js -> '../_lib/x.js'；functions/api/chat/x.js -> '../../_lib/x.js'。
 *
 * 需要的环境变量（Pages 控制台 → 环境变量）：
 *   MAKERS_MODELS_KEY     Makers 模型网关密钥（永不下发浏览器）
 *   PROXY_ACCESS_KEYS     对外访问令牌白名单，逗号/分号/换行分隔；不配置则本路由 503（fail-closed）
 *   PROXY_ALLOWED_ORIGINS 浏览器跨域白名单；不配置则不返回任何 ACAO；配置 * 对任意网页开放
 *
 * 安全默认：env 双形态读取、缺配置显式失败、白名单 CORS、令牌 fail-closed、
 * no-store、平台密钥只发官方网关、SSE/JSON 统一零缓冲透传。
 */

// ---------- 配置读取：context.env 优先，全局常量形态兜底（typeof 守卫） ----------
// Pages 标准注入是 context.env；部分形态以全局常量注入，KV 等绑定更是只走全局变量。

export function envStr(env, name) {
  const fromEnv = env && env[name];
  if (fromEnv != null && String(fromEnv).trim()) return String(fromEnv).trim();
  try {
    const v = globalThis[name];
    if (v != null && String(v).trim()) return String(v).trim();
  } catch { /* 名称未定义为全局，忽略 */ }
  return '';
}

// 严格布尔：字符串 "false" 是非空真值，禁止 !!envStr(...)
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

export function listConfig(env, name) {
  return envStr(env, name).split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
}

// ---------- HTTP 小工具 ----------

export function bearer(request) {
  const auth = request.headers.get('authorization') || '';
  return /^bearer\s+/i.test(auth) ? auth.replace(/^bearer\s+/i, '').trim() : '';
}

// 白名单命中回显具体 Origin（带 Vary）；显式 * 才对任意网页开放；未配置则不返回 ACAO。
export function corsHeaders(request, env) {
  const headers = {
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-api-key',
    'access-control-max-age': '86400',
  };
  const allow = listConfig(env, 'PROXY_ALLOWED_ORIGINS');
  const origin = request.headers.get('origin');
  if (allow.includes('*')) {
    headers['access-control-allow-origin'] = '*';
  } else if (allow.length) {
    headers.vary = 'Origin';
    if (origin && allow.includes(origin)) headers['access-control-allow-origin'] = origin;
  }
  return headers;
}

export function json(request, env, value, status = 200, extra = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      ...corsHeaders(request, env),
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      ...extra,
    },
  });
}

export function options(request, env) {
  return new Response(null, { status: 204, headers: corsHeaders(request, env) });
}

// ---------- 准入：fail-closed。返回 {} 放行，或返回 Response 拒绝 ----------

export function gate(request, env) {
  const keys = listConfig(env, 'PROXY_ACCESS_KEYS');
  if (!keys.length) {
    return json(request, env, { error: { message: '代理未开放：未配置 PROXY_ACCESS_KEYS' } }, 503);
  }
  const token = bearer(request) || request.headers.get('x-api-key') || '';
  if (!token) {
    return json(request, env, { error: { message: '缺少凭证：Authorization Bearer 或 x-api-key' } }, 401);
  }
  if (!keys.includes(token)) {
    return json(request, env, { error: { message: '访问令牌无效' } }, 403);
  }
  if (!envStr(env, 'MAKERS_MODELS_KEY')) {
    return json(request, env, { error: { message: '服务端未配置 MAKERS_MODELS_KEY' } }, 503);
  }
  return {};
}

// ---------- Makers Models 模型名归一化：裸名补 @makers/，含 / 的 provider/model 原样透传 ----------

export function normalizeModel(payload) {
  if (!payload || typeof payload.model !== 'string' || !payload.model.trim()) return;
  const model = payload.model.trim();
  if (model.includes('/')) { payload.model = model; return; }
  payload.model = '@makers/' + model.replace(/^@?makers-?/, '');
}

// ---------- 主 handler：OpenAI 兼容 /chat/completions 代理（流式零缓冲透传） ----------

const UPSTREAM = 'https://ai-gateway.edgeone.link/v1/chat/completions';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return options(request, env);
  if (!['GET', 'POST'].includes(request.method)) {
    return json(request, env, { error: { message: 'Method Not Allowed' } }, 405);
  }

  // GET 作为轻量健康探针（不含敏感信息）；正式探针见文末 onRequestProbe
  if (request.method === 'GET') {
    return json(request, env, { ok: true, route: new URL(request.url).pathname });
  }

  const denied = gate(request, env);
  if (denied instanceof Response) return denied;

  if (!(request.headers.get('content-type') || '').includes('application/json')) {
    return json(request, env, { error: { message: '仅接受 application/json 请求' } }, 415);
  }

  const raw = await request.text();
  let payload;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    return json(request, env, { error: { message: '请求体不是有效的 JSON' } }, 400);
  }
  if (!payload.model || !String(payload.model).trim()) {
    return json(request, env, { error: { message: '缺少 model 字段', type: 'invalid_request_error' } }, 400);
  }
  normalizeModel(payload);

  let upstream;
  try {
    upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + envStr(env, 'MAKERS_MODELS_KEY'),
      },
      body: JSON.stringify(payload),
      signal: request.signal, // 客户端断开 → 同步取消上游
    });
  } catch (e) {
    return json(request, env, { error: { message: '无法连接模型网关：' + (e && e.message ? e.message : 'network error') } }, 502);
  }

  // SSE 流与 JSON 错误统一透传：保留状态码与 content-type，零缓冲
  const headers = corsHeaders(request, env);
  headers['cache-control'] = 'no-store';
  const ct = upstream.headers.get('content-type');
  if (ct) headers['content-type'] = ct;
  return new Response(upstream.body, { status: upstream.status, headers });
}

export default onRequest;

// ---------- 配置探针：复制为 functions/health.js，只回布尔，不泄密 ----------

export function onRequestProbe({ request, env }) {
  if (request.method !== 'GET') {
    return json(request, env, { error: { message: 'Method Not Allowed' } }, 405);
  }
  return json(request, env, {
    ok: true,
    config: {
      MAKERS_MODELS_KEY: !!envStr(env, 'MAKERS_MODELS_KEY'),
      PROXY_ACCESS_KEYS: listConfig(env, 'PROXY_ACCESS_KEYS').length > 0,
      PROXY_ALLOWED_ORIGINS: listConfig(env, 'PROXY_ALLOWED_ORIGINS').length > 0,
    },
  });
}

/*
 * ----------------------------------------------------------------------------
 * 同源路由变体（functions/api/chat/completions.js，服务本站页面）：
 * 1. 去掉 gate 与 CORS：OPTIONS 直接 204 且不带任何 ACAO 头——跨站浏览器调用被拦，
 *    平台密钥不会被跨站盗刷。
 * 2. 密钥优先级改为「请求自带 BYOK 令牌 > 服务端 MAKERS_MODELS_KEY」：
 *      const apiKey = bearer(request) || envStr(env, 'MAKERS_MODELS_KEY');
 * 3. 若允许客户端自定义上游 base：平台密钥只能发官方默认网关；自定义 base 必须
 *    要求调用方自带密钥，否则拒绝（防 SSRF / 密钥外流）。
 *
 * 通用反代变体（非 Makers 目标）：
 *   const targetBase = requireEnv(env, 'TARGET_BASE_URL').replace(/\/+$/, '');
 *   loadConfig 失败（缺变量）时返回 503 而非 500，语义是「服务未配置」。
 */
