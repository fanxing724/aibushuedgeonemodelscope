# EdgeOne Pages 运行时与路由参考

面向 EdgeOne 国际版（EdgeOne Makers，pages.edgeone.ai / edgeone.ai）。内容来自官方文档与已成功部署项目的实证；每条规则在文末「证据来源」可追溯。

## 目录

1. [三类函数模型，先判定再动手](#1-三类函数模型先判定再动手)
2. [文件路由规则](#2-文件路由规则)
3. [Handler 与 context](#3-handler-与-context)
4. [运行时能力与硬限制](#4-运行时能力与硬限制)
5. [环境变量与平台绑定（KV）](#5-环境变量与平台绑定kv)
6. [Makers Models 模型网关](#6-makers-models-模型网关)
7. [edgeone.json 与 CLI](#7-edgeonejson-与-cli)
8. [证据来源](#8-证据来源)

---

## 1. 三类函数模型，先判定再动手

EdgeOne 体系里「函数」出现在三个不同入口，运行时、目录、入口写法不可互换。

| 模型 | 函数目录 | 运行位置 / 运行时 | 入口写法 | 典型信号 |
|---|---|---|---|---|
| **Pages Edge Functions**（经典目录） | `functions/` | 全球边缘节点 / Edge Runtime（V8，Web Service Worker API） | 命名导出 `onRequest`（可同时 `export default onRequest`） | 仓库根有 `functions/`，纯静态站点 + 轻 API/代理 |
| **Pages Edge Functions**（新目录） | `edge-functions/` | 同上，**运行时与路由规则完全相同**，只是目录与产品命名升级 | 官方模板常用 `export default function onRequest` | `edgeone pages init` 新生成、Makers 模板 |
| **Pages Cloud Functions（Node）** | `node-functions/`（CLI 生成名；直接上传场景亦见 `cloud-functions/` 文件夹名） | 云中心 / Node.js v20.x，完整 Node 生态 | `onRequest*` 同形；Express/Koa 时 `export default app` | 需要 `node:` 内置模块、npm 原生模块、WebSocket、长计算 |
| **EdgeOne CDN 边缘函数**（非 Pages） | 无文件路由，控制台创建函数 + 配置触发规则（HOST/Path/后缀） | 边缘节点 / FetchEvent 模型 | `addEventListener('fetch', e => ...)` | 独立于 Pages 项目，挂在已接入 EdgeOne 的站点域名上 |

判定规则：

- **`functions/` 与 `edge-functions/` 不是两种运行时**，是同一 Edge Runtime 的新旧目录名，官方两套文档的路由表、Handler 表、限制表逐字相同。不要把 `functions/` 重命名成 `edge-functions/`，也不要反过来；沿用仓库现有目录。
- 同一项目不要混用两个 Edge 目录，也不要让 Edge 函数跨函数根目录（`functions/` 之外）import 模块——实证会触发构建期 `Could not resolve` 或运行期 `545 Error return from script`。
- 需要 Node 内置模块 / 框架 / WebSocket / 超过 200ms CPU 的任务，迁到 `node-functions/`，不要给 Edge Runtime 打 polyfill。
- 用户给出已成功部署的参考仓库时，其目录、共享模块位置、导出形式是强证据，优先于通用惯例。
- 官方模板实证（`TencentEdgeOne/pages-templates`）：`pages-blob-template` 同时含 `edge-functions/` 与 `cloud-functions/`；`next-mix-render-template` 同时含 `edge-functions/` 与 `node-functions/`。即 Edge 与 Cloud(Node) 目录可以并存于一个项目、各跑各的路由，但两个 Edge 目录不要并存。
- 证据优先级：① 当前项目 `edgeone pages init` 生成结构与本地 `pages dev` 实测；② 官方文档；③ 与目标运行时相同的近期官方模板；④ 已成功部署的同类项目。文档与模板冲突时保留可运行结构，做最小探针部署，不要把任一套目录写成全局唯一规则。`TencentEdgeOne/edgefunctions-examples` 仅适用于 CDN 边缘函数，不要把其 `addEventListener` 入口套到 Pages。

---

## 2. 文件路由规则

Edge 两个目录（`functions/`、`edge-functions/`）与 `node-functions/` 的路由映射规则一致，仅根目录名不同。下表以 `functions/` 为例：

```text
functions/index.js                  ->  /                         （根路由；会接管首页而非 index.html）
functions/hello-pages.js            ->  /hello-pages
functions/api/cards.js              ->  /api/cards
functions/api/visit/index.js        ->  /api/visit                （目录 + index.js = 目录本身）
functions/api/users/[id].js         ->  /api/users/1024           （单段动态，params.id）
functions/api/[[default]].js        ->  /api/books/list、/api/1024（多段 catch-all，params.default 为数组）
```

路由铁律：

1. **静态资源优先**：函数路由与静态文件路径冲突时，请求优先命中静态资源；没有匹配到函数路由时回退静态资源。根目录放了 `edge-functions/index.js` 会接管 `/`，首页静态 HTML 失效——catch-all 与根路由要谨慎。
2. **大小写敏感**：`/helloworld` 只命中 `helloworld.js`，不命中 `HelloWorld.js`。
3. **尾斜杠可选**：`/hello-pages` 与 `/hello-pages/` 等价。
4. **动态段**：`[name].js` 只匹配单一路径段，值在 `context.params.name`；`[[name]].js` 匹配该目录下任意多段，但不会越过其前缀目录（`functions/api/[[default]].js` 不匹配 `/v2/vip/1024`）。官方示例统一用 `[[default]].js` 命名，跟随官方。
5. **下划线前缀不注册路由**：`functions/_lib/`、`functions/_internal.js` 这类 `_` 开头的文件/目录不会成为对外路由，用于放共享模块（Cloudflare Pages 同构约定，已在生产项目实证）。
6. **共享模块必须用相对路径导入，且路径深度要数对**：

   ```text
   functions/api/x.js             -> import { x } from '../_lib/x.js'
   functions/api/chat/x.js        -> import { x } from '../../_lib/x.js'
   ```

   打包器不解析 tsconfig `paths`，也不跟随函数根目录之外的软链；路径写错在部署构建期报 `Could not resolve`。
7. 纯 ESM：`import/export` 语法；无构建步骤，不能用 TS 路径别名与需要打包的裸导入（Node 目录除外，且需遵循脚手架约定）。

---

## 3. Handler 与 context

### 3.1 Handler 形式

```js
// 任意方法（GET/POST/PATCH/PUT/DELETE/HEAD/OPTIONS）
export async function onRequest(context) { /* ... */ }

// 按方法拆分（Edge 与 Node 目录均支持）
export function onRequestGet(context) {}
export async function onRequestPost(context) {}
// onRequestPut / onRequestPatch / onRequestDelete / onRequestHead / onRequestOptions
```

- Edge 目录中命名导出与 `export default onRequest` **都被官方支持**；已部署项目普遍同时写两者，实证可正常运行。跟随仓库现有风格即可，不必删除其中一种。
- 不支持 Service Worker 的 `addEventListener('fetch', ...)`（那是 CDN 边缘函数模型）。
- 函数必须返回 `Response`（或 `Promise<Response>`）。

### 3.2 context 字段（按运行时不同）

**Edge Runtime（functions/ 与 edge-functions/）**：

| 字段 | 说明 |
|---|---|
| `request` | 标准 Web `Request`；EdgeOne 扩展信息在 `request.eo`（如 `request.eo.geo` 客户端地理信息），读取前做可选链 |
| `params` | 动态路由参数，如 `[id].js` 的 `context.params.id` |
| `env` | Pages 环境变量与部分绑定（见第 5 节，存在两种注入形态） |
| `waitUntil(p)` | 延长事件生命周期以跑后台任务；不要用它承载客户端必须等待的响应工作 |

**Node Runtime（node-functions/）**：`uuid`（EO-LOG-UUID）、`params`、`env`、`clientIp`、`geo`、`server`（`{ region, requestId }`）、`request`；可用 `process`、`node:os`、`node:crypto` 等。

### 3.3 可用 Web API（Edge Runtime）

全局可用：`fetch`（出站请求）、`Request`/`Response`/`Headers`、`ReadableStream`（SSE 透传基础）、`TextEncoder`/`TextDecoder`、`URL`/`URLSearchParams`、`crypto`（Web Crypto）、`caches`、Cookies API、`atob`/`btoa`、`AbortController`。

注意：CLI 本地调试环境中 `fetch` 不能访问 EdgeOne 节点缓存或回源地址；本地联调上游用真实公网地址。

---

## 4. 运行时能力与硬限制

| 项 | Edge Functions（边缘） | Node Functions（云端） |
|---|---|---|
| 运行时 | V8，JavaScript（ES2023+），无 Node API | Node.js v20.x，完整 npm 生态、原生模块 |
| 代码包大小 | 5 MB / 函数 | 128 MB |
| 请求 body | 1 MB | 6 MB |
| 执行时长 | CPU 时间片 200 ms/次（**不含 I/O 等待**，故 `fetch` 上游与流式转发不受此限） | 30 s 墙钟 |
| 冷启动 / 位置 | 毫秒级 / 3200+ 边缘节点 | 相对较长 / 云中心 |
| WebSocket | 不支持 | 支持（Upgrade 处理） |
| 免费额度（参考） | 300 万次调用/月、300 万 ms CPU/月 | 以控制台配额页为准 |

架构含义（实证模式）：Edge 函数只做鉴权、改头、透传；prompt 拼装、SSE 帧解析、摘要、文件解析这类 CPU 密集活放到浏览器或 Node 函数。Edge 函数里 `new Response(upstream.body, ...)` 直传流是合规且零 CPU 压力的做法。

Node Functions 使用框架的硬性约定：Express/Koa 全部路由收拢到**一个** `[[default]].js` 文件，不启动 HTTP Server、不监听端口，文件末尾 `export default app`。

---

## 5. 环境变量与平台绑定（KV）

### 5.1 环境变量的两种读取形态

- **标准形态：`context.env.NAME`**——Pages Functions 官方文档写法，新项目默认只用它。
- **全局常量形态：直接引用 `NAME`**——EdgeOne 边缘函数的注入形态之一；同一函数在 Pages 上两种形态都可能出现。已部署项目实证的稳妥写法是「env 优先、全局兜底」，全局引用必须加 `typeof` 守卫，否则打包期可能 ReferenceError：

```js
export function envStr(env, name) {
  const fromEnv = env && env[name];
  if (fromEnv != null && String(fromEnv).trim()) return String(fromEnv).trim();
  try {
    const v = globalThis[name];
    if (v != null && String(v).trim()) return String(v).trim();
  } catch { /* 全局未定义，忽略 */ }
  return '';
}
```

不要走另一个极端：只写全局裸引用（在 `context.env` 形态下会读不到）；也不要把变量名拼错后指望兜底——配置缺失要显式失败（见 5.4）。

规格：变量名 ≤ 255 字节、值 ≤ 1000 字节；控制台支持批量粘贴 `.env`。

### 5.2 KV 绑定：全局变量，不在 env 里

KV 命名空间在控制台「项目 → KV 存储」绑定，绑定时指定**变量名**（如 `CARDS_KV`）；绑定后以全局变量注入，官方示例直接 `await my_kv.get(...)`，不从 `env` 解构。访问前同样做存在性守卫：

```js
async function kvGet(key) {
  if (typeof CARDS_KV === 'undefined' || !CARDS_KV || !CARDS_KV.get) return null;
  try { return await CARDS_KV.get(key); } catch { return null; }
}
```

KV Runtime API：

| 方法 | 签名 / 说明 |
|---|---|
| `get(key, type?)` | `type` 为 `'text'`（默认）/ `'json'` / `'arrayBuffer'` / `'stream'`，也可传 `{ type }`；键不存在返回 `null` |
| `put(key, value)` | value 支持 string / ArrayBuffer / ArrayBufferView / ReadableStream，单值 ≤ 25 MB |
| `delete(key)` | 删除键 |
| `list({ prefix?, limit?, cursor? })` | 遍历键；`limit` 默认/上限 256；返回 `{ keys, list_complete, cursor }`（字段名以运行时为准，做好兼容） |

约束：key ≤ 512 B 且仅支持数字、字母、下划线；账户容量 1 GB、最多 10 个命名空间；**最终一致性，60 秒内全球同步**；KV 只能在函数内调用，浏览器不可达。适合配置、卡片、计数器这类小数据，不适合强一致事务。

### 5.3 密钥与 SSRF 红线

- 平台密钥只存服务端环境变量；浏览器与开放代理调用方永远拿不到。
- 上游基址不接受客户端任意传入后附带平台密钥：允许用户自带 `base` 时必须要求其自带 key，平台密钥只发往官方默认网关地址（防 SSRF 与密钥外流）。
- 健康探针只回布尔状态（如 `{ builtin: true }`），不回变量值、内部地址、令牌、异常栈。

### 5.4 fail-closed 模式

对外代理类路由：访问令牌白名单未配置 → 503（整体关闭，不退化成公开中继）；无令牌 → 401；令牌无效 → 403；上游密钥缺失 → 503。可直接复用 `assets/route-template.js`。

---

## 6. Makers Models 模型网关

EdgeOne Makers 的统一模型接入，OpenAI 兼容协议。仓库 `edgeone-aichat` 的全部模型调用都走它。

- **Base URL**：`https://ai-gateway.edgeone.link/v1`
- **鉴权**：`Authorization: Bearer <MAKERS_MODELS_KEY>`（Makers 控制台 Models → API Key 创建，配到 Pages 环境变量）
- **端点**：`POST /chat/completions`（支持 `stream: true` 的 SSE）、`GET /models`（**网关可能不提供，返回 404，调用侧必须准备内置清单兜底**）
- **模型 ID 规则**：

  | 来源 | ID 形态 | 示例 | 计费 |
  |---|---|---|---|
  | 内置模型 | `@makers/<model>` | `@makers/deepseek-v4-flash`、`@makers/kimi-k2.6`、`@makers/hy3`、`@makers/minimax-m3` | Makers 限量额度 |
  | 自费 BYOK | `<provider>/<model>` | `anthropic/claude-sonnet-5` | 计入绑定的厂商账户 |

  便捷归一化（实证）：裸模型名（不含 `/`）自动补 `@makers/` 前缀（`deepseek-v4-flash` → `@makers/deepseek-v4-flash`）；含 `/` 的按 `provider/model` 原样透传。模型清单会更新，以控制台「模型与厂商概览」为准。
- **Agent 项目免配 key**：`edgeone.json` 中声明 `"agents": { "framework": "openai-agents-sdk" }`（还支持 claude-agent-sdk、langgraph、crewai、deepagents），部署后平台自动注入网关环境变量。
- cURL 形态：

  ```bash
  curl -X POST "https://ai-gateway.edgeone.link/v1/chat/completions" \
    -H "Authorization: Bearer $MAKERS_MODELS_KEY" -H "Content-Type: application/json" \
    -d '{"model":"@makers/deepseek-v4-flash","stream":true,"messages":[{"role":"user","content":"hi"}]}'
  ```

典型架构（实证）：浏览器同源调本站 `/api/*`（函数用服务端 key 转发网关，页面零接触密钥）；第三方 OpenAI 客户端调本站 `/v1/*`（函数先校验本站自签访问令牌，通过后替换为服务端 key 再转发，双层密钥）。

---

## 7. edgeone.json 与 CLI

- `edgeone.json` 放项目根，可覆盖构建命令/输出目录，配置 `redirects`、`rewrites`、`headers`、`caches`（source 支持通配符），声明 `node-functions` 入口与 `agents.framework`。
- Pages CLI：

  ```bash
  npm install -g edgeone
  edgeone pages init      # 生成 edge-functions/ 或 node-functions/ 骨架
  edgeone pages link      # 关联项目，拉取 KV 绑定与环境变量
  edgeone pages dev       # 本地调试（Makers 项目用 edgeone makers dev，默认 http://localhost:8088）
  edgeone pages env ls / env pull [-f .env.prod] / env add NAME value
  edgeone makers link / makers dev / makers deploy -n <项目名>
  ```

- Git 推送即触发构建部署；直接上传 ZIP 时，`index.html`、函数目录、`edgeone.json` 必须在压缩包**首层**，上传后用 `unzip -l` 核对，多包一层目录会导致函数全部 404 / `545`。

---

## 8. 证据来源

官方文档（国际站 pages.edgeone.ai 与中文文档站内容一致）：

- EdgeOne 国际版文档站首页（Pages 文档总入口）：https://edgeone.ai/document/162227908259442688
- Pages Functions（`functions/` 目录、Handler、context、Runtime API）：https://edgeone.cloud.tencent.com/pages/document/162936866445025280 ；国际站路径 `/zh/document/edge-functions`
- Edge Functions（`edge-functions/` 目录、5MB/1MB/200ms 限制）：https://pages.edgeone.ai/zh/document/edge-functions
- Cloud/Node Functions 概览与 Node Functions（128MB/6MB/30s、WebSocket、Express 约定）：https://edgeone.cloud.tencent.com/pages/document/185234005644472320 、/184787642236784640
- KV 存储（绑定、get/put/delete/list、容量与一致性）：https://edgeone.cloud.tencent.com/pages/document/162936897742577664
- Makers Models 集成（网关地址、模型 ID、鉴权、Agent 免配 key）：https://pages.edgeone.ai/zh/document/makers-models-integration
- edgeone.json：https://edgeone.cloud.tencent.com/pages/document/162936771610066944
- EdgeOne CLI：https://edgeone.cloud.tencent.com/pages/document/162936923278893056
- 直接上传（根目录放置 edge-functions/cloud-functions）：https://cloud.tencent.cn/document/product/1552/127371
- CDN 边缘函数（环境变量全局访问、触发规则）：https://www.tencentcloud.com/document/product/1145/62764

实证项目：`github.com/fanxing724/edgeone-aichat`（经典 `functions/` + `_lib/` 双层相对导入、env 双形态读取、KV 全局守卫、SSE 透传、`/api` 同源无 CORS 与 `/v1` 双层密钥代理、模型名归一化，均在生产运行）。
