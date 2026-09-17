---
name: edgeone-functions
description: 编写、审查或部署 EdgeOne Pages 边缘函数(Pages Functions,国际版)。当涉及 /functions 目录、onRequest 路由、context.env 配置、返回 JSON/流式响应、CORS、本地测试、上线自查,或排查边缘函数 404/401/跨域/配置不生效时使用。
---

# EdgeOne Pages Functions

## 基准

国际版(EdgeOne Pages / Makers)公开教程少且以国内版为主,两版行为和字段不完全一致。**本技能以可跑通的源码为基准**;凡官方文档提到但源码未验证的,标 `【未证实】`,用前先部署一条最小用例验证,不要当既成事实写进代码注释或方案里。

## 运行时模型

- `functions/` 目录里的 ESM 文件 = 一条边缘路由。纯静态项目放这个目录就有服务端能力:无需框架、无需构建、无需 `package.json`。
- 能力面 = 瘦身版 Service Worker:`fetch` + Web Streams + `Request`/`Response`/`Headers`/`URL`/`TextEncoder`。
- **没有** `fs`/`process`/`require`/Node 内置模块,不能长连接。实例无状态、随时回收 → 不要在模块顶层缓存业务数据。
- **拿不到 stdout** → 排障只能靠"配置探针路由"+ 本地测试。这条决定了下面两件事是标配:每个项目写一个免鉴权 status 路由,每个项目带一个能本地跑函数的测试文件。

## 源码已验证的写法

| 写法 | 说明 |
|---|---|
| `export async function onRequest(context)` | 入口。命名导出 `onRequest` 才是主体 |
| `const { request, env } = context` | 只有这两个字段被源码用到并被验证 |
| `export default onRequest` | 每文件都带,平台不报错;主要是给本地测试和跨运行时兼容 |
| `context.env.NAME` | 读控制台变量(见下方兜底) |
| `new Response(body, { status, headers })` | `body` 可以是另一个 `Response` 的 `.body`(ReadableStream),边到边吐 |
| 全局 `fetch()` | 出站调用;`'user-agent'` 等头可以手工覆写 |
| `await request.text()` | 读原始 body |
| `OPTIONS` → `new Response(null, { status: 204, headers })` | 预检手动处理,没有 middleware |

`【未证实】`(官方文档提及、本仓库未用到):动态段 `[id].js` + `context.params`、catch-all `[[name]].js`、`waitUntil`、`request.eo.geo`、`_` 前缀文件不生成路由、`onRequestGet`/`onRequestPost` 分方法导出、静态资源与 `functions/` 的优先级。

## 路由

`functions/` 下的相对路径去掉扩展名 = URL 路径,一个文件一条路由:

```
functions/health.js          →  /health
functions/v1/users.js        →  /v1/users
functions/v1/chat/completions.js → /v1/chat/completions
```

约束:
- 文件必须 ESM(`export`)。
- 零依赖是刻意选择。要引 npm 包就得先确认平台打包行为,通常不值当——**能内联就内联**。
- 路由路径写在各文件自己的 `fetch`/响应里,**不要塞进共享逻辑或常量**(换路由就得改公共代码,是设计错误)。
- `【未证实】` `functions/` 里以 `_` 开头的文件是否被排除路由。不确定就把共享模块放 `functions/` 之外,或每个文件各抄一份(抄的份数一多必然漂移,尽早验证)。

## 配置:一律来自 env

任何随部署而变的东西——域名、上游地址、密钥、UA、开关——**只能来自 env**。

```js
function envStr(env, name) {
  const v = env && env[name];
  if (v) return String(v).trim();
  const g = typeof globalThis !== 'undefined' ? globalThis[name] : undefined;
  if (typeof g !== 'undefined' && g) return String(g).trim();   // 注入路径文档未明 → 双路兜底
  return '';
}

function requireEnv(env, name) {
  const v = envStr(env, name);
  if (!v) throw new Error(`缺少环境变量 ${name}`);
  return v;
}
```

- **缺失就报错,不要回退到硬编码默认值。** 写死的域名/路径/密钥是定时炸弹:换环境静默连到错误目标,且必然把内部地址泄进公开仓库。
- 目标地址**绝不接受调用方传入**(只读 env),否则等于 SSRF + 凭据外流。
- 布尔/可选开关用 `!!envStr(...)`,不要和字符串比较。

**每个项目配一个免鉴权探针路由**,把"配置到底读到了没有"暴露出来——只返回布尔,**永不回显变量值**:

```js
// GET /health → {"config":{"target":true,"fallbackKey":false},"version":"2026-09-17"}
```

配了变量但探针说没配 → 读取路径问题(试 `globalThis` 兜底),不是没生效。

## handler 骨架

见 `assets/route-template.js`。要点顺序固定:

```js
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return preflight(request, env);   // ① 预检最先
  const allowed = ['POST'];                                          // ② 方法白名单
  if (!allowed.includes(request.method)) return json(request, env, { error: { message: 'Method Not Allowed' } }, 405);
  let cfg; try { cfg = loadConfig(env); } catch (e) { return json(request, env, { error: { message: e.message } }, 500); }  // ③ 配置缺失早失败
  const authed = gate(request, env);                                 // ④ 鉴权在业务之前
  if (authed instanceof Response) return authed;
  // ⑤ 干活
}
```

**顺序即安全**:预检 → 方法 → 配置 → 鉴权 → 业务。鉴权排在任何出站 `fetch` 之前,"没带凭据"要 401 而不是顺手放行。

## 返回响应

```js
json(request, env, obj, status);                                   // 带 CORS + no-store
new Response(upstream.body, { status: upstream.status, headers }); // 零缓冲透传
Response.redirect(request.url + '/x', 302);                        // 【未证实】redirect 工厂在国际版可用,用前测
```

- API 响应一律 `cache-control: no-store`。带鉴权的响应被边缘缓存 = 串号。
- 透传时 `status` 和 `content-type` **从上游带出**,别改写,上游的错误体才能原样到客户端。
- 校验格式和转发复用同一个字符串:`raw = await request.text(); JSON.parse(raw)` 只为验格式,发出去的是 `raw`。`parse→stringify` 往返会吃掉你不认识的字段。

## CORS

没有 middleware,每个路由文件各一份。

- 白名单命中时回显具体 origin **且带 `Vary: origin`**。回显不带 Vary,CDN 会把 A 源的响应发给 B 源,白名单等于失效。
- `*` 配 `Authorization` 头本身可行(它不是 cookie 类凭据);浏览器真正拒的是 **`credentials:'include'` 遇上 `*`**。
- `access-control-allow-headers` 必须覆盖该路由实际接受的头。声明漏了 `x-api-key` 而代码读它 → 预检失败。
- 白名单为空时若默认 `*`,要清楚这意味着任何人可以在自己网页里调你的函数——**函数侧默认没有额度概念**。别因为"只是探针路由"就硬编码 `*` 绕过配置。

## 本地测试(不部署)

只用标准 Web API 的副产品:Node 18+ 直接 `import` 函数文件、手搓 `context` 跑。

```js
const mod = await import('./functions/v1/users.js');
const ctx = (init) => ({ request: new Request('https://edge.test/v1/users', init), env: { /* 直接传变量 */ } });
const r = await mod.onRequest(ctx({ method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
console.log(r.status, await r.json());
```

- 要测出站而不打真实服务:用 `node:http` 起临时假上游,`env` 里把目标指到 `127.0.0.1:<port>`,让函数自己 fetch 自己。
- 这套打法覆盖:鉴权分支、错误透传、字段映射、流式清洗——全都不需要上线。**把这个文件当第一份产物。**

## 上线自查

1. 控制台建项目,框架选**纯静态**,上传整个目录(含 `functions/`)。
2. 先 `curl https://域名/health`。返回 HTML 或 404 → `functions/` 没被识别或不在根。
3. 用假凭据打一次接口,确认错误信息读得懂(尤其流式接口——见 `references/streaming-proxy.md` §6)。
4. 真实配置全量过一遍所有路由。
5. 出站被上游按 UA/IP 拦(如 Cloudflare `error code: 1010`):换 env 里的 UA 试;仍不通是按出口 IP 拦,换区域或找上游加白——**不要在代码里写死 UA 重试策略**。

## 通用坑

- 模块顶层的变量不是"进程级缓存",跨请求不保证存活。
- 流式响应里 `await upstream.text()` = 亲手废掉流式。
- 把 `env` 或完整上游 URL 打进错误响应 = 泄内部信息。
- 边缘无本地状态,限流要靠 KV/外部存储 → **默认假定"没限流"**,凡"服务端持有密钥 + CORS 开放"的组合都是公开提款机。
- 一个函数文件里塞多条路由逻辑 = 反模式;一条路由一个文件,共享逻辑抽模块(位置见 §路由)。

## Resources

- `assets/route-template.js` — 复制起手骨架:env 严格读取、探针、CORS、方法白名单、JSON/透传响应,无硬编码默认值
- `references/streaming-proxy.md` — SSE 解析/输出范式、流末尾 terminal 事件、跨 chunk 文本过滤状态机、协议翻译分层与丢字段清单(做透传/改写时读)
