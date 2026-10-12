# SSE 流式代理与协议翻译（Edge Runtime）

在 EdgeOne Pages Edge 函数里代理 OpenAI 兼容的流式对话。Edge 函数 CPU 片只有 200ms 且不含 I/O 等待，**流式转发必须零缓冲直传**；只有在确实需要改写字节或翻译协议时才进入读写循环。

## 目录

1. [三种模式选型](#1-三种模式选型)
2. [SSE 协议与解析坑（含完整解析器）](#2-sse-协议与解析坑含完整解析器)
3. [模式 A：纯透传（默认，零 CPU）](#3-模式-a纯透传默认零-cpu)
4. [模式 B：边解析边改写 + 跨 chunk 标签过滤状态机](#4-模式-b边解析边改写--跨-chunk-标签过滤状态机)
5. [模式 C：协议翻译（Chat ↔ Responses 等）](#5-模式-c协议翻译chat--responses-等)
6. [超时、取消与信号传播](#6-超时取消与信号传播)
7. [错误与状态码透传](#7-错误与状态码透传)
8. [浏览器端解析模板](#8-浏览器端解析模板)
9. [非流式与参数容错](#9-非流式与参数容错)

---

## 1. 三种模式选型

| 模式 | 何时用 | 函数侧做法 | CPU 成本 |
|---|---|---|---|
| A. 纯透传 | 只做鉴权、换密钥、模型名归一化 | `new Response(upstream.body, …)` 直传 | 近乎零 |
| B. 解析改写 | 过滤泄漏标签、注入内容、统计 token | ReadableStream 双端队列，逐帧解析再 enqueue | 每帧少量 CPU |
| C. 协议翻译 | 上游与客户端讲不同 SSE 协议（如上游 Chat 协议，客户端要 Responses 协议） | 解析上游事件序列，按目标协议事件顺序合成 | 每帧少量 CPU |

不要对流式响应调用 `await upstream.text()` / `.json()`——那会缓冲整个回答，既慢又可能把函数拖过限制，还破坏逐字体验。

## 2. SSE 协议与解析坑（含完整解析器）

OpenAI 兼容 SSE 的形态：

```text
data: {"id":"...","choices":[{"delta":{"content":"你好"}}]}

data: {"choices":[{"delta":{"content":"，"}}]}

data: [DONE]
```

解析铁律：

1. **事件以空行（`\n\n`）分隔**；一个事件可含**多条** `data:` 行（按规范应换行拼接）；字段行形如 `data: 值`（冒号后一个可选空格）；以 `:` 开头的是注释/心跳，忽略。
2. **一个事件可能跨多个 TCP chunk，一个 chunk 也可能含多个事件**；流结束时可能没有尾随空行。必须维护 buffer、按 `\n` 切行、EOF 时 flush，绝不对 chunk 直接 `JSON.parse`。
3. `data: [DONE]` 是终端标记，不是 JSON；收到后结束。
4. 行尾可能带 `\r`；`decode()` 要带 `{ stream: true }`；读完 `reader.releaseLock()`。
5. `delta.content` 可能缺失/为 null（role 帧、reasoning 帧）；增量拼接，不假设每帧都有正文。
6. 错误可能以 HTTP 非 2xx + JSON（开流前）或 SSE 内错误事件（开流后）出现，两种都要识别。
7. 透传时保留 `text/event-stream` 与 `cache-control: no-store`，不被边缘缓存命中。

严谨解析器（async generator，正确处理多行 data、CR、EOF flush）：

```js
async function* sseData(body) {
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines = [];

  const acceptLine = (rawLine) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      const event = dataLines.length ? { ready: true, data: dataLines.join('\n') } : { ready: false };
      dataLines = [];
      return event;
    }
    if (line.startsWith(':')) return { ready: false }; // 心跳/注释
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
    return { ready: false };
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const event = acceptLine(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
        if (event.ready) yield event.data;
      }
    }
    buffer += decoder.decode();
    if (buffer) { const e = acceptLine(buffer); if (e.ready) yield e.data; }
    const tail = acceptLine('');
    if (tail.ready) yield tail.data;
  } finally {
    reader.releaseLock();
  }
}

// for await (const data of sseData(upstream.body)) {
//   if (data === '[DONE]') break;
//   let ev; try { ev = JSON.parse(data); } catch { continue; }
//   ...
// }
```

## 3. 模式 A：纯透传（默认，零 CPU）

```js
// functions/api/chat/completions.js
import { envStr } from '../_lib/env.js';

const UPSTREAM = 'https://ai-gateway.edgeone.link/v1/chat/completions';

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method !== 'POST') {
    return jsonResponse({ error: { message: 'Method Not Allowed' } }, 405);
  }
  if (!(request.headers.get('content-type') || '').includes('application/json')) {
    return jsonResponse({ error: { message: '仅接受 application/json' } }, 415);
  }
  const payload = await request.json().catch(() => null);
  if (!payload) return jsonResponse({ error: { message: '请求体不是有效 JSON' } }, 400);
  normalizeModel(payload); // 裸模型名补 @makers/ 前缀

  const apiKey = bearerToken(request) || envStr(env, 'MAKERS_MODELS_KEY');
  if (!apiKey) return jsonResponse({ error: { message: '缺少 API 密钥' } }, 401);

  let upstream;
  try {
    upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
      body: JSON.stringify(payload),
      signal: request.signal,
    });
  } catch (e) {
    return jsonResponse({ error: { message: '无法连接上游：' + e.message } }, 502);
  }

  // 非 2xx 也走 body 透传（此时是 JSON 错误体），保持状态码与 content-type
  const headers = { 'cache-control': 'no-store' };
  const ct = upstream.headers.get('content-type');
  if (ct) headers['content-type'] = ct;
  return new Response(upstream.body, { status: upstream.status, headers });
}
```

要点：`upstream.body` 是 `ReadableStream`，直接交给 `Response`，运行时负责泵数据，函数不在每帧耗 CPU。

## 4. 模式 B：边解析边改写 + 跨 chunk 标签过滤状态机

队列两端小步处理：解析一帧、改一帧、enqueue 一帧，禁止把完整回答攒在内存再输出。**无损旁路观察**（只统计不改写）时优先把原始字节 enqueue、解析仅用于旁路，避免重编码差异。

```js
function transformSse(body, transformDelta) {
  const reader = body.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let buffer = '';

  const stream = new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) { controller.close(); return; }
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n');
      buffer = parts.pop() || '';
      for (const line of parts) {
        const s = line.trim();
        if (!s || s.startsWith(':')) continue;
        if (!s.startsWith('data:')) continue;
        const data = s.slice(5).trim();
        if (data === '[DONE]') { controller.enqueue(encoder.encode('data: [DONE]\n\n')); continue; }
        let json; try { json = JSON.parse(data); } catch { continue; }
        const delta = json.choices?.[0]?.delta;
        if (delta?.content) delta.content = transformDelta(delta.content);
        controller.enqueue(encoder.encode('data: ' + JSON.stringify(json) + '\n\n'));
      }
    },
    cancel(reason) { reader.cancel(reason); },
  });
  return stream;
}
```

### 跨 chunk 文本过滤：状态机 + 扣留

要删掉泄漏的 thinking 标签时，标签可能被 SSE 拆成 `<thin` / `ing>` 两帧。无状态正则一定漏。套路是维护「是否在标签内」状态，并对帧尾可能是标签前缀的部分**先扣住不发**：

```js
function makeTagFilter(open = '<thin', close = '</thin') {
  let stripping = false, buf = '';
  // 尾部若是 open/close 的前缀，扣住，避免漏出半个标签
  const hold = (s, pat) => {
    for (let k = Math.min(s.length, pat.length - 1); k > 0; k--) {
      if (s.endsWith(pat.slice(0, k))) return k;
    }
    return 0;
  };
  return {
    push(chunk) {
      let out = ''; buf += chunk;
      for (;;) {
        if (!stripping) {
          const i = buf.indexOf(open);
          if (i < 0) { const k = hold(buf, open); out += buf.slice(0, buf.length - k); buf = buf.slice(buf.length - k); break; }
          out += buf.slice(0, i); buf = buf.slice(i + open.length);
          const g = buf.indexOf('>'); buf = g >= 0 ? buf.slice(g + 1) : '';
          stripping = true;
        } else {
          const j = buf.indexOf(close);
          if (j < 0) { buf = buf.slice(buf.length - hold(buf, close)); break; }
          const after = buf.slice(j + close.length);
          const g = after.indexOf('>'); if (g < 0) { buf = after; break; }
          buf = after.slice(g + 1); stripping = false;
        }
      }
      return out;
    },
    flush() { const rest = stripping ? '' : buf; buf = ''; return rest; }, // 卡在标签里残余整段丢
  };
}

// 非流式分支用同一语义的一次性清洗：
// const clean = (t) => (t || '').replace(/<thin[^>]*>[\s\S]*?<\/thin[^>]*>/g, '').trim();
```

两个易错点（实测）：

- `hold` 的 k 必须从 `pat.length - 1` 起；等于全长会与自身匹配，每帧都扣留，死锁式吞字。
- `flush()` 时仍在 stripping 状态的残余必须丢弃，否则会把被过滤内容的开头吐出去。
- 代价：标签前后文本会延迟几十字出现；首字延迟敏感时把 `open` 取短（`<thin` 而非 `<thinking>`）。
- 已验证：把 `<think`、`ing>秘密</th`、`inking>正文` 分三帧喂入，输出恰为 `正文`。

## 5. 模式 C：协议翻译（Chat ↔ Responses 等）

### 输出事件要成对、要补 terminal

- `enqueue` 传 `Uint8Array`，别传字符串；同时写 `event:` 与 `data:`——OpenAI Chat 只发 `data:`，但 Responses 客户端按 `event:` 分发，少写收不到。
- 首字延迟敏感：`response.created` 抢在任何内容前发出。
- 无内容时不要伪造 item 事件，用惰性初始化：首个 delta 到达才补 `output_item.added` + `content_part.added`。

Responses 风格事件顺序：

```text
response.created → response.in_progress
→ response.output_item.added → response.content_part.added
→ N × response.output_text.delta
→ response.output_text.done → response.content_part.done → response.output_item.done
→ response.completed
```

**上游中途异常时，finally 不能只 releaseLock**：否则流变成 error，既无 `completed` 也无 `failed`，客户端一直等。

```js
async start(controller) {
  try {
    /* 读上游、发 delta ... */
    send('response.completed', { response: { id: rid, status: 'completed', output, output_text: text } });
  } catch (e) {
    send('response.failed', { response: { id: rid, status: 'failed', error: { message: String(e && e.message || e) } } });
  } finally {
    if (typeof controller.close === 'function') controller.close();
  }
}
```

### 翻译分层（每层可独立单测）

```text
onRequest          ← 只做 HTTP：解析、鉴权、调上游、决定流式/非流式
├─ toBRequest      ← 纯函数：A 请求 → B 请求
├─ toAResponse     ← 纯函数：B 响应 → A 响应
├─ streamConvert   ← 纯函数 + 流：B SSE → A SSE
└─ makeTagFilter   ← 纯逻辑：文本清洗
```

四个映射函数不碰 `Response`、不碰 `context`，输入输出全是普通对象/字符串，因此能在 Node 里直接测。

### 丢字段清单（Responses → Chat 实例）

| A 侧字段 | B 侧对应 | 处理 | 静默降级的后果 |
|---|---|---|---|
| `max_output_tokens` | `max_tokens` | 映射 | 未传不设上限 → 上游可能给很大值，计费/超时风险，应有默认值 |
| `instructions` | `messages[0].role=system` | 映射 | — |
| `tool_choice: {type:'function',name}` | `{type:'function',function:{name}}` | **必须转结构** | 原样直传 400 |
| `previous_response_id` | 无 | **丢弃并显式报错** | 客户端以为有服务端会话，静默丢上下文 |
| `reasoning` / `store` / `parallel_tool_calls` | 部分无对应 | 丢弃 | 同上 |
| `finish_reason:'length'` | `status` | 映射为 `incomplete` | 恒返回 `completed` 会让客户端误判结束 |

**「未知字段」策略写在函数开头**：透传代理丢字段合理，但改变语义的（会话状态、指定工具）应 400 拒绝或原样透出，不要默默降级。

## 6. 超时、取消与信号传播

| 场景 | 处理 |
|---|---|
| 客户端主动停止 | 浏览器 `AbortController.abort()`；函数侧把 `request.signal` 透传给上游 `fetch`，两端一起断；上线后仍要压测运行时的取消传播 |
| 上游久不回响应头 | 首字节看门狗（实证阈值 60s），超时中断并给明确错误 |
| 流中途静默挂死 | 每收到 chunk 重置 idle 定时器（实证 60s），触发则 abort |
| 页面卸载 | 浏览器监听 `pagehide` 调 abort，避免悬挂连接占住发送按钮 |
| 平台回收函数实例 | 流泵由运行时托管；必须完成的收尾（写 KV 等）用 `context.waitUntil`，但不要把响应内容放进去 |

浏览器端中断后要能**保留已生成的部分**：把最后增量文本缓存在变量里，catch 到 abort 且已有文本时，把半截内容作为正式消息落库，而不是报错丢弃。

## 7. 错误与状态码透传

```js
// upstream.ok 判断必须排在把 body 交给转换器之前；一旦进了转换器，原始状态码与 content-type 就丢了
if (!upstream.ok) {
  const headers = { 'cache-control': 'no-store' };
  const ct = upstream.headers.get('content-type');
  if (ct) headers['content-type'] = ct;
  return new Response(upstream.body, { status: upstream.status, headers });
}
```

1. 入站校验失败用 4xx，错误体用 OpenAI 形态 `{ error: { message, type? } }`。
2. 上游非 2xx：保留状态码与 content-type 透传错误体，不要送进 SSE 转换器。
3. 网络层异常 → 502 + 安全错误信息；不回显密钥、内部主机名细节。
4. 所有响应带 `cache-control: no-store`。
5. 鉴权分层不要混用：缺令牌 401、令牌无效 403、代理未配置令牌白名单 503（fail-closed）、上游密钥缺失 503。

## 8. 浏览器端解析模板

```js
async function streamChat(payload, onDelta, signal) {
  const res = await fetch('/api/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({})))?.error?.message || '';
    throw new Error(res.status + ' ' + detail);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', content = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const s = line.trim();
      if (!s.startsWith('data:')) continue;
      const data = s.slice(5).trim();
      if (data === '[DONE]') continue;
      let json; try { json = JSON.parse(data); } catch { continue; }
      const piece = json.choices?.[0]?.delta?.content;
      if (piece) { content += piece; onDelta(content); }
    }
  }
  if (!content) throw new Error('API 未返回可用内容');
  return content;
}
```

渲染节流：用 `requestAnimationFrame` 合并同一帧内多次 `onDelta`，只在用户接近底部时自动滚动，避免长回复布局抖动。

## 9. 非流式与参数容错

- 非流式（`stream:false`）用于摘要、补全等后台 JSON 生成：直接 `data.choices[0].message.content`，设较小 `max_tokens` 与低 `temperature`。
- **参数降级实证**：部分模型不接受 `thinking` / `reasoning_effort`，会回 400。捕获首个 400 后剥离这些参数、补回 `temperature/top_p` 重试一次，并按「apiBase + model」记住该模型不支持思考模式，后续不再尝试。
- 模型列表：网关可能没有 `/models`（404）。函数侧回落内置已知清单（`@makers/deepseek-v4-flash` 等），前端引导手填模型名；不要把 404 当致命错误。
