# edgeone-functions skill

教 AI（编码 Agent）编写 **EdgeOne Pages 边缘函数**的技能包（SKILL.md 格式，适用于 Qoder CLI 及同类支持 `skills/` 目录的 Agent）。

内容以**国际版可跑通的源码**为基准整理。国际版公开教程少、且多以国内版文档为主，两版行为与字段不完全一致，因此凡是官方文档提及但源码未验证的写法，都在文中标 `【未证实】`，使用前需部署一条最小用例验证。

## 安装

放到 Agent 的技能目录下即可（保持 `edgeone-functions/` 这层文件夹名，它需与 `SKILL.md` 的 `name` 一致）：

```bash
cp -r skills/edgeone-functions ~/.qoder-cn/skills/
```

或作为项目级技能：

```bash
cp -r skills/edgeone-functions <你的项目>/.qoder/skills/
```

然后重开会话或执行 `/skills reload`，用 `/skills list` 确认已加载。

## 使用

```
/edgeone-functions
```

Agent 在涉及 `/functions` 目录、`onRequest` 路由、`context.env`、返回 JSON/流式响应、CORS、本地测试、上线自查，或排查边缘函数 404/401/跨域/配置不生效时也会自动匹配。

## 内容

| 文件 | 说明 |
|---|---|
| `SKILL.md` | 主文档：运行时模型、路由约定、handler 与 context、env 配置、响应写法、CORS、本地测试、上线自查、通用坑 |
| `references/streaming-proxy.md` | 按需加载：SSE 解析与输出、流末尾 terminal 事件、跨 chunk 文本过滤状态机、协议翻译分层与丢字段清单 |
| `assets/route-template.js` | 复制起手的路由骨架：env 严格读取（缺配置即报错，无硬编码默认值）、配置探针、CORS 白名单、方法白名单、JSON/零缓冲透传 |

## 关于 route-template.js

12 条分支已在 Node 18+ 下实跑验证（`onRequest` 与探针导出可直接 `import` 调用）：OPTIONS 预检、方法白名单、缺 env 报错、GET/POST、坏 JSON、鉴权三态（放行/401/403/通过）、CORS 命中回显与非命中不回显。

因为它只用标准 Web API，所以**不需要部署到 EdgeOne 就能测试**——这也是技能里反复强调的本地测试打法。

## 许可

未指定。使用前请先与维护者确认。
