---
name: edgeone-functions
description: 开发、迁移、审查或排障 EdgeOne 国际版（edgeone.ai）Pages Functions 与 EdgeOne 边缘函数。涉及 functions/、edge-functions/、cloud-functions/ 或 node-functions/，onRequest、动态路由、context.env、KV/AI、CORS、SSE、本地调试、404/401/配置不生效时使用；先区分 Pages Edge、Pages Node 与 CDN Edge Functions，避免混用入口和运行时。
---

# EdgeOne 国际版 Functions

本技能面向 EdgeOne 国际版（edgeone.ai）。先识别产品和运行时，再写代码；官方仓库同时存在多套函数模型，目录、入口和可用 API 不能互换。

## 先做运行时判定

| 目标 | 常见信号 | 入口与约束 |
|---|---|---|
| Pages Edge Functions（经典） | 项目根目录 `functions/` | Web API/Service Worker 运行时；命名导出 `onRequest` 或 `onRequestGet` 等 |
| Pages Edge Functions（新模板） | `edge-functions/` | Edge 运行时；官方模板常用默认导出的 `onRequest` |
| Pages Node/Cloud Functions | `cloud-functions/` 或 `node-functions/`，需要 Node 包/框架 | Node.js 运行时；遵循项目脚手架的默认导出和上下文，不套用 Edge 限制 |
| EdgeOne CDN Edge Functions | 控制台函数、`addEventListener('fetch', ...)`、触发规则 | 非 Pages 文件路由；使用 FetchEvent/Service Worker 模型 |

优先沿用仓库现有目录和入口。空项目或约定不明时，不凭记忆选目录：先读 [references/runtime-routing.md](references/runtime-routing.md)，再以当前官方文档、模板或 `edgeone pages init` 生成结果为准。不要把 `functions/` 自动重命名成 `edge-functions/`；两者在官方材料中仍并存。

用户给出已成功部署的参考仓库时，把它的函数目录、共享模块位置和导出形式视为当前项目的强证据。例如经典 `functions/` 项目常把共享代码放在 `functions/_lib/`，路由同时提供命名 `onRequest` 和 `export default onRequest`；不要在没有运行时验证时将它改成另一套目录模型。

## Pages Edge Functions 工作流

1. 检查项目根、构建输出目录、函数目录、`package.json`、`edgeone.json` 和现有导出风格。
2. 按文件路由建最小 handler；共享代码放到项目已验证不会暴露成路由的位置。
3. 先处理方法、鉴权、配置和输入，再发起上游请求。
4. 为鉴权、CORS、上游错误和流式中断写本地测试；再用 `edgeone pages dev` 做运行时测试。
5. 部署后先测最小健康路由，再测真实接口和 SSE 完整结束事件。

经典 `functions/` 路由的官方约定：

```text
functions/index.js                 -> /
functions/users.js                 -> /users
functions/api/visit/index.js       -> /api/visit
functions/api/users/[id].js        -> /api/users/:id
functions/api/[[path]].js          -> /api/*
```

可用命名 handler 包括 `onRequest` 和 `onRequestGet/Post/Put/Patch/Delete/Head/Options`。上下文已确认包含：

- `request`：标准 `Request`，EdgeOne 扩展信息可见 `request.eo`；先做可选链和字段存在性检查。
- `params`：动态路由参数。
- `env`：Pages 环境变量。
- `waitUntil(promise)`：延长后台任务生命周期；不要用它承载客户端必须等待的工作。

新目录模板可能使用 `export default async function onRequest(context)`。导出方式必须跟目录约定和现有模板一致，不要为了“兼容”盲目同时导出默认值与命名值。

## 配置与密钥

直接从 `context.env` 读取部署变量。不要增加 `globalThis[name]` 兜底：官方 Pages Functions 上下文已提供 `env`，兜底会掩盖项目关联或变量配置错误。

```js
function envStr(env, name) {
  const value = env?.[name];
  return value == null ? '' : String(value).trim();
}

function envBool(env, name, fallback = false) {
  const value = envStr(env, name).toLowerCase();
  if (!value) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['0', 'false', 'no', 'off'].includes(value)) return false;
  throw new Error(`${name} 必须是 true/false`);
}
```

- 密钥、上游地址、允许源和开关从 env/平台绑定读取；缺失时明确失败。
- 不用 `!!envStr(...)` 解析布尔值，字符串 `"false"` 也是真值。
- 上游 URL 不接受客户端任意传入，避免 SSRF 和服务端凭据外流。
- 健康路由只返回配置是否存在，不返回值、内部 URL、token 或异常栈。
- KV、Pages Blob、Edge AI 等平台绑定以当前项目模板为准；不要假设它们都位于 `env`。官方模板中存在全局 KV/AI 绑定。

## HTTP、安全与代理

推荐顺序：`OPTIONS` → 方法白名单 → 必需配置 → 鉴权 → 输入校验 → 出站请求 → 响应。

- API 响应默认 `Cache-Control: no-store`；流式响应使用合适的 `Content-Type`，不要被缓存。
- CORS 白名单命中时回显具体 `Origin` 并设置 `Vary: Origin`。没有配置白名单时默认不返回 ACAO；只有明确配置 `*` 才开放给任意网页。
- `Access-Control-Allow-Headers` 必须覆盖代码读取的自定义请求头。
- 透传上游错误时保留状态码和内容类型，不把错误响应送进成功流转换器。
- 不向客户端返回 `env`、异常栈、内部地址或上游凭据。
- 客户端断开时，把 `request.signal` 传给支持取消的上游 `fetch`；后台任务才使用 `waitUntil`。

普通代理尽量零缓冲：

```js
const upstream = await fetch(target, init);
const headers = new Headers();
headers.set('cache-control', 'no-store');
headers.set('content-type', upstream.headers.get('content-type') || 'application/octet-stream');
return new Response(upstream.body, { status: upstream.status, headers });
```

需要解析、过滤或翻译 SSE 时，读取 [references/streaming-proxy.md](references/streaming-proxy.md)。不要对流式响应调用 `await upstream.text()`。

## 本地验证与部署排障

直接上传 ZIP 时，`index.html`、`functions/` / `edge-functions/` 和项目配置必须位于压缩包根目录，不要多包一层项目文件夹。打包后用 `unzip -l` 检查首层路径；“编译成功”不能证明上传根目录和运行时路由正确。

优先使用官方 CLI：

```bash
npm install -g edgeone
edgeone pages init
edgeone pages link
edgeone pages dev
```

纯函数和 handler 也可用 Node 测试，但 `.js` 中的 ESM 只有在最近的 `package.json` 含 `"type":"module"`（或由 TS/ESM runner 加载）时才能直接 `import`。不要宣称任意 Node 18 项目都能直接导入。

部署后按以下顺序定位：

1. 404/返回静态 HTML：检查函数目录是否位于平台识别的项目根或构建输出根，以及路由文件名是否匹配当前目录模型。
2. 变量缺失：确认 `pages link` 关联项目和部署环境，直接检查 `context.env`；不要用全局变量掩盖问题。
3. 401/403：区分缺少凭据与凭据无效，确认预检允许实际认证头。
4. 502/上游错误：先透传状态和安全的错误体；再检查 UA、出口 IP、超时和取消。
5. SSE 卡住：确认首事件、增量事件、`[DONE]`/terminal 事件、异常 terminal 事件及 reader 释放。
6. 需要 Node 内置模块或框架：迁移到 Pages Node/Cloud Functions，而不是给 Edge 运行时加 polyfill。

若静态首页和所有函数路由同时返回 `545 Error return from script`，先检查 ZIP 是否多包一层目录，再检查是否混用 `functions/` 与 `edge-functions/` 或跨函数根目录导入模块。记录响应中的 `X-NWS-LOG-UUID`，到控制台运行时日志定位；不要只根据 CI 构建成功宣称可用。

## Resources

- [assets/route-template.js](assets/route-template.js)：经典 `functions/` 的安全起手骨架；严格 env、默认关闭跨域、token 鉴权、无缓存响应。
- [references/runtime-routing.md](references/runtime-routing.md)：三类函数模型、目录/导出选择、官方仓库证据；创建或迁移函数时读取。
- [references/streaming-proxy.md](references/streaming-proxy.md)：SSE 帧解析、跨 chunk 过滤、协议翻译、错误与结束事件；流式代理时读取。
