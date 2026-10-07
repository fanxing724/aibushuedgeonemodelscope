# 流式反代与协议翻译

EdgeOne Pages Functions 支持 `ReadableStream` 响应。本文覆盖:透传/改写上游 SSE、输出另一套 SSE 协议、跨 chunk 文本过滤、协议翻译层设计。

## 1. 按事件解析上游 SSE

不要把每个网络 chunk 当成一个事件，也不要只按单行抓 `data:`。合法 SSE 事件可跨 chunk，并可包含多条 `data:` 行；流结束时还可能没有尾随空行。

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
      const event = dataLines.length
        ? { ready: true, data: dataLines.join('\n') }
        : { ready: false };
      dataLines = [];
      return event;
    }
    if (line.startsWith(':')) return { ready: false };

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
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const event = acceptLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        if (event.ready) yield event.data;
      }
    }

    buffer += decoder.decode();
    if (buffer) {
      const event = acceptLine(buffer);
      if (event.ready) yield event.data;
    }
    const finalEvent = acceptLine('');
    if (finalEvent.ready) yield finalEvent.data;
  } finally {
    reader.releaseLock();
  }
}

for await (const data of sseData(upstream.body)) {
  if (data === '[DONE]') break;
  let event;
  try { event = JSON.parse(data); } catch { continue; }
  // event.choices?.[0]?.delta?.content
}
```

典型错误：`decode()` 不带 `{ stream:true }`；按 chunk 或单行假定事件完整；忽略多行 `data:`；EOF 不 flush；`JSON.parse` 不容错；reader 不释放。

## 2. 输出 SSE 事件

```js
const enc = new TextEncoder();
const send = (type, extra) =>
  controller.enqueue(enc.encode(`event: ${type}\ndata: ${JSON.stringify(Object.assign({ type }, extra))}\n\n`));
```

- `enqueue` 传 `Uint8Array`,别传字符串。
- 同时写 `event:` 和 `data:`。OpenAI Chat 只发 `data:`,但 Responses API 客户端按 `event:` 分发,少写收不到。
- 首字延迟敏感:`response.created` 抢在任何内容前发出。
- 无内容时不要伪造 item 事件 → 用惰性初始化(`ensureMsgItem()`),首个 delta 到达时才补 `output_item.added` + `content_part.added`。

Responses 风格事件顺序:

```
response.created → response.in_progress
→ response.output_item.added → response.content_part.added
→ N × response.output_text.delta
→ response.output_text.done → response.content_part.done → response.output_item.done
→ response.completed
```

## 3. 流末尾必须补 terminal 事件

`reader.read()` 抛异常(上游中途断)时,若 `finally` 只做 `releaseLock()`,异常从 `async start()` 冒出去 → 流变成 error,**既无 `completed` 也无 `failed`**,客户端一直等。

```js
async start(controller) {
  try {
    /* 读上游、发 delta */
    send('response.completed', { response: { id: rid, status: 'completed', output, output_text: text } });
  } catch (e) {
    send('response.failed', { response: { id: rid, status: 'failed', error: { message: String(e && e.message || e) } } });
  } finally {
    if (typeof controller.close === 'function') controller.close();
  }
}
```

调用上游 `fetch` 时传入 `signal: request.signal`，让客户端断开能取消上游连接；上线后仍要压测运行时的取消传播。

## 4. 跨 chunk 字符串过滤:状态机 + 扣留

要删内容里泄漏的 thinking 标签,标签可能被 SSE 拆成 `<thin` / `ing>` 两帧。正则和无状态 `replace` 一定漏。套路:

```js
function makeTagFilter(open = '<thin', close = '</thin') {
  let stripping = false, buf = '';
  // 尾部若是 open 的前缀,先扣住不发,避免漏出半个标签
  const hold = (s, pat) => { for (let k = Math.min(s.length, pat.length - 1); k > 0; k--) if (s.endsWith(pat.slice(0, k))) return k; return 0; };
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
    flush() { const rest = stripping ? '' : buf; buf = ''; return rest; },   // 卡在标签里就整段丢
  };
}
```

非流式分支用同一语义的一次性清洗:

```js
const clean = (t) => (t || '').replace(/<thin[^>]*>[\s\S]*?<\/thin[^>]*>/g, '').trim();
```

两个易错点:
- `hold` 的 `k` 必须从 `pat.length - 1` 起。等于全长会与自身匹配 → 每帧都扣留 → 死锁式吞字。
- `flush()` 时若仍 `stripping`,残余必须丢弃,否则把被过滤内容的开头吐出去。

代价:扣留会让标签前后的文本延迟几十字出现。首字延迟敏感时把 `open` 取得尽量短(`<thin` 而非 `<thinking>`)。

【实测】把 `<think` 与 `ing>秘密</th` + `inking>正文` 分到三个 SSE 帧里喂进去,输出恰为 `正文`,证明跨 chunk 成立。

## 5. 协议翻译层:分层与丢字段

翻译类函数(A→B 协议转换)按这个边界切,每层都能单测:

```
onRequest          ← 只做 HTTP:解析、鉴权、调上游、决定流式/非流式
├─ toBRequest      ← 纯函数:A 请求 → B 请求
├─ toAResponse     ← 纯函数:B 响应 → A 响应
├─ streamConvert   ← 纯函数 + 流:B SSE → A SSE
└─ makeTagFilter   ← 纯逻辑:文本清洗
```

四个映射函数不碰 `Response`、不碰 `context`,输入输出全是普通对象/字符串,因此能在 Node 里直接测。

### 丢字段清单(Responses → Chat 实例)

| A 侧字段 | B 侧对应 | 处理 | 静默降级的后果 |
|---|---|---|---|
| `max_output_tokens` | `max_tokens` | 映射 | 未传时不设上限 → 上游可能给很大值,计费/超时风险,应有默认值 |
| `instructions` | `messages[0].role=system` | 映射 | — |
| `tool_choice: {type:'function',name}` | `{type:'function',function:{name}}` | **必须转结构** | 原样直传会 400 |
| `previous_response_id` | 无 | **丢弃** | 客户端以为有服务端会话 → 静默丢上下文。至少要显式报错 |
| `reasoning` / `store` / `parallel_tool_calls` | 部分无对应 | 丢弃 | 同上 |
| `finish_reason:'length'` | `status` | 恒返回 `completed` | 应为 `incomplete` |

**"未知字段"策略写在函数开头。** 透传代理丢字段是合理的,但会改变语义的(会话状态、指定工具)应 400 拒绝或原样透出,别默默降级。

## 6. 流式反代的错误透传(最常踩)

```js
if (stream && !upstream.ok) {          // 上游在开始推流前就报错
  const out = corsHeaders(request, env);
  const ct = upstream.headers.get('content-type');
  out['content-type'] = ct || 'application/json';
  out['cache-control'] = 'no-store';
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
```

判 `upstream.ok` 必须排在把 `upstream.body` 交给转换器之前。一旦进了转换器,原始状态码和内容类型就已经丢了。
