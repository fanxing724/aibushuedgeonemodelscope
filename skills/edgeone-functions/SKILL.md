---
name: edgeone-functions
description: 开发、迁移、审查或排障 EdgeOne 国际版（EdgeOne Makers，pages.edgeone.ai / edgeone.ai）Pages 函数与 CDN 边缘函数，以及国际站 Git、CLI、ZIP 部署和预览验收。涉及 functions/、edge-functions/、node-functions/（云端 Node 运行时）、onRequest、文件路由 [id]/[[default]]、context.env 与全局绑定、KV、Makers Models 网关（ai-gateway.edgeone.link、@makers/）、CORS、SSE 流式透传、edgeone.json、本地 edgeone pages/makers dev 调试，以及 404/401/503/545/SSE 卡住等问题时使用。先区分 Pages Edge、Pages Node（Cloud Functions）与 CDN Edge Functions 三个入口，不混用目录、运行时与导出方式。
---

# EdgeOne 国际版 Functions

面向 EdgeOne 国际版（EdgeOne Makers）。先判定入口与运行时，再写代码；官方同时维护多套函数模型，目录、上下文、可用 API 不能互换。完整证据与路由全表见 [references/runtime-routing.md](references/runtime-routing.md)。

## 1. 先做运行时判定（最容易错的一步）

| 目标 | 目录 / 信号 | 运行时与入口 |
|---|---|---|
| **Pages Edge Functions（经典）** | 项目根 `functions/` | Edge Runtime（V8 + Web Worker API）；命名导出 `onRequest`，可同时 `export default onRequest` |
| **Pages Edge Functions（新）** | `edge-functions/` | **同一 Edge Runtime、同一套路由与限制**，只是目录名升级；官方模板常用 `export default function onRequest` |
| **Pages Cloud Functions（Node）** | `node-functions/`（CLI 生成名；直接上传亦识别 `cloud-functions/`）；需要 npm 包、`node:` 模块、WebSocket | Node.js v20 云中心；Handler 同形，Express/Koa 必须收拢进一个 `[[default]].js` 并 `export default app` |
| **CDN 边缘函数（非 Pages）** | 控制台创建函数 + 触发规则（HOST/Path/后缀），无文件路由 | FetchEvent 模型 `addEventListener('fetch', …)`，不用于 Pages 项目内部 |

关键澄清（旧版技能在此处有错）：

- **`functions/` 与 `edge-functions/` 不是两种运行时**，官方两份文档的路由表、Handler、限制逐字相同。不要互相重命名，沿用仓库现有目录，同一项目不要混用两个 Edge 目录。
- **命名导出与 default 导出都被官方支持**。经典目录命名导出为主，新模板 default 导出为主；已部署项目同时写 `export async function onRequest` 和 `export default onRequest` 实证可正常运行。跟随项目风格，不要删除其中一种。
- **环境变量存在两种注入形态**：标准是 `context.env.NAME`，但部分注入形态以全局常量出现，KV 绑定官方示例更是直接用全局变量（如 `await CARDS_KV.get()`，不在 `env` 里）。正确做法是 env 优先、`typeof` 守卫的全局兜底（模板已内置），不要只认一种，也不要裸引用全局名。
- 用户给出**已成功部署的参考仓库**时，其函数目录、共享模块位置、导出形式是强证据，优先于通用惯例，没有运行时验证不要改目录模型。

## 2. 文件路由铁律

以经典 `functions/` 为例（`edge-functions/`、`node-functions/` 规则相同）：

```text
functions/index.js                  -> /
functions/hello.js                  -> /hello
functions/api/visit/index.js        -> /api/visit
functions/api/users/[id].js         -> /api/users/:id      单段动态，context.params.id
functions/api/[[default]].js        -> /api/x、/api/x/y    多段 catch-all（不越过 /api 前缀）
functions/_lib/env.js               -> 不注册路由（_ 前缀为私有模块）
```

- **静态资源优先**：函数与静态文件路径冲突时返回静态文件；未匹配函数路由的请求回退静态资源。根目录 `index.js` 或顶层 `[[default]].js` 会接管 `/`，慎用。
- 路由**大小写敏感**，尾斜杠可选。catch-all 官方统一命名 `[[default]].js`。
- **`_` 前缀文件/目录不成为路由**，放共享库；导入必须按目录深度写相对路径（`functions/api/x.js` → `../_lib/x.js`；`functions/api/chat/x.js` → `../../_lib/x.js`）。打包器不解析 tsconfig `paths`、不跟随函数根外软链，写错在构建期报 `Could not resolve`。
- Edge 目录纯 ESM、无构建步骤，不能用 Node API；需要 Node 生态/长任务/WebSocket 转 `node-functions/`。

## 3. 硬限制（决定架构，写代码前先对照）

| 项 | Edge（functions / edge-functions） | Node（node-functions） |
|---|---|---|
| 代码包 / 请求 body | 5 MB / 1 MB | 128 MB / 6 MB |
| 时长 | 200 ms CPU/次（**不含 I/O 等待**；fetch 上游与流泵不计） | 30 s 墙钟 |
| 能力 | V8、ES2023+、Web API（fetch/Streams/Crypto/AbortController），无 Node 模块，无 WebSocket | 完整 Node 20、npm 原生模块、WebSocket |
| 位置 / 冷启动 | 3200+ 边缘节点 / 毫秒级 | 云中心 / 较慢 |

架构含义：Edge 函数只做鉴权、改头、透传；prompt 拼装、SSE 解析、摘要、文件解析等 CPU 活放浏览器或 Node 函数。流式回复用 `new Response(upstream.body, …)` 直传，合规且近零 CPU。

context：Edge 为 `{ request, params, env, waitUntil }`，地理信息 `request.eo.geo`（可选链读取）；Node 为 `{ request, params, env, uuid, clientIp, geo, server }` 且可用 `process` 与 `node:*`。不支持 `addEventListener`（那是 CDN 模型）。函数必须返回 `Response`。

## 4. 配置、密钥与 KV

- 变量一律从配置读取，缺失显式失败。布尔值用严格解析（`"false"` 是非空真值，禁止 `!!envStr(...)`）。
- 上游地址不接受客户端任意传入并附带平台密钥：自定义 base 必须自带 key，**平台密钥只发官方默认网关**（防 SSRF 与密钥外流）。
- 健康探针只回布尔值（如 `{ proxy, gateway }`），不回变量值、内部 URL、令牌、异常栈。
- KV：控制台绑定命名空间时指定变量名（如 `CARDS_KV`），运行时以**全局变量**注入，访问前 `typeof CARDS_KV !== 'undefined'` 守卫。API：`get(k,'json')` / `put(k,v)` / `delete(k)` / `list({prefix,limit,cursor})`；key ≤512B 仅字母数字下划线、value ≤25MB；最终一致、60 秒全球同步；只能在函数内调用。

## 5. HTTP、CORS 与代理

推荐处理顺序：`OPTIONS` → 方法白名单 → 必需配置 → 鉴权 → 输入校验 → 出站 fetch → 透传响应。

- 平台**不自动注入 CORS**，全部手写。两种实证模式：
  - **同源页面 API（`/api/*`）**：故意不输出任何 `Access-Control-Allow-*` 头，跨站浏览器调用直接被拦，是防平台密钥被盗刷的第一道防线。
  - **对外开放代理（`/v1/*`）**：白名单命中回显具体 `Origin` + `Vary: Origin`；是否对未配置来源放行 `*` 要显式决定（公开 API 才 `*`，内部服务不配 ACAO）；`Allow-Headers` 必须覆盖实际读取的头。
- 所有响应 `cache-control: no-store`；透传保留上游状态码与 content-type，上游错误体不要送进流转换器；不向客户端回 `env`、堆栈、内部地址、凭据。
- 鉴权分层不要混用：无令牌 401、令牌无效 403、**未配置令牌白名单 503（fail-closed，不退化成公开中继）**、上游密钥缺失 503。
- 取消传播：把 `request.signal` 传给上游 fetch；客户端断开两端一起断。后台收尾才用 `waitUntil`，不承载响应内容。
- 流式代理（SSE 帧解析、跨 chunk 处理、看门狗、中断保留半截回复、400 参数降级）读 [references/streaming-proxy.md](references/streaming-proxy.md)；不要对 SSE 响应调 `.text()`/`.json()`。

## 6. Makers Models 网关（国际站模型接入）

- Base URL `https://ai-gateway.edgeone.link/v1`，OpenAI 兼容；密钥 `MAKERS_MODELS_KEY`（控制台 Models → API Key）。
- 模型 ID：内置 `@makers/<model>`（如 `@makers/deepseek-v4-flash`、`@makers/kimi-k2.6`），自费 BYOK 为 `<provider>/<model>`；裸模型名自动补 `@makers/` 前缀，含 `/` 原样透传。
- `/models` 可能 404（网关不提供列表），函数侧回落内置清单、引导手填，不当致命错误。
- 双层密钥实证架构：页面同源调 `/api/*`（服务端密钥，前端零接触）；第三方客户端调 `/v1/*`（校验本站自签访问令牌，通过后替换为服务端密钥转发，调用方永远拿不到上游 key）。
- Agent 项目在 `edgeone.json` 声明 `"agents": {"framework": "openai-agents-sdk" | "claude-agent-sdk" | "langgraph" | "crewai" | "deepagents"}`，部署后自动注入网关变量。

## 7. 工作流

1. 检查项目根、构建输出目录、函数目录、`package.json`、`edgeone.json`、现有导出风格；按第 1 节判定运行时。
2. 新路由直接从 [assets/route-template.js](assets/route-template.js) 复制（含 env 双形态读取、fail-closed gate、CORS、SSE 透传、健康探针变体），共享代码拆 `_lib/`。
3. 先写方法、鉴权、配置、输入校验，再发起上游请求；密钥与上游基址按第 4 节处理。
4. 本地 `edgeone pages link` 拉配置后 `edgeone pages dev` 联调（Makers/Agent 项目用 `edgeone makers dev`，默认 localhost:8088）；纯函数逻辑可用 Node 跑，但 `.js` ESM 需最近的 `package.json` 含 `"type":"module"`。
5. 部署后先测健康路由，再测真实接口与 SSE 完整结束（`[DONE]`、异常 terminal 事件、reader 释放）。

## 8. 部署与排障清单

Git 自动发布、国际站 CLI、手动 ZIP、Preview 与 Production 的选择和验收见 [国际版部署](references/global-deployment.md)。静态首页的 ZIP 将 `index.html` 放在包根，有函数或 `edgeone.json` 时一并放在包根；用 `unzip -l` 核对目录。

1. **404 / 返回静态 HTML**：函数目录不在识别的项目根（或 ZIP 多包一层）；路由文件名/大小写与目录模型不符；静态文件同名抢先命中。
2. **545 Error return from script（首页与所有函数同时挂）**：先查 ZIP 是否多包目录，再查是否混用 `functions/` 与 `edge-functions/`、是否跨函数根导入模块；记录响应里的 `X-NWS-LOG-UUID` 去控制台运行时日志定位。
3. **变量缺失**：确认 `edgeone pages link` 的项目与环境；先用 `context.env`，再按模板加全局兜底；不要假设 KV 在 `env` 里。
4. **401/403/503**：对照第 5 节鉴权分层；确认 OPTIONS 预检放行实际认证头。
5. **502 / 上游错误**：透传状态码与安全错误体；查 UA、出口连通性、超时与取消信号。
6. **SSE 卡住**：首字节看门狗、chunk 间 idle 看门狗、`[DONE]`/异常终止、客户端 abort 与半截内容保留（见 streaming-proxy.md）。
7. **需要 Node 内置模块/框架/WebSocket/超过 200ms CPU**：迁 `node-functions/`，不要给 Edge Runtime 加 polyfill。

## Resources

- [references/runtime-routing.md](references/runtime-routing.md)：三个入口的完整对照、路由全表、context 差异、Edge/Node 限制、环境变量与 KV API、Makers Models、CLI 与官方文档链接。新建/迁移/审查函数时读取。
- [references/streaming-proxy.md](references/streaming-proxy.md)：SSE 三种代理模式、严谨帧解析器（多行 data/EOF flush）、跨 chunk 标签过滤状态机、Chat↔Responses 协议翻译与丢字段清单、terminal 事件、看门狗与取消传播、浏览器解析模板、参数降级。写流式代理或协议转换时读取。
- [assets/route-template.js](assets/route-template.js)：经典 `functions/` 可直接复制的安全代理骨架（env 双形态读取与 envBool/requireEnv、fail-closed gate、Bearer/x-api-key、CORS 白名单、Makers 模型名归一化、SSE 透传、no-store），附同源路由、通用反代与健康探针变体。
