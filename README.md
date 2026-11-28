# AI 不会部署系列 · Agent 技能包

两个面向编码 Agent 的 SKILL.md 技能：一个面向 **EdgeOne 国际版 Pages Functions**，一个面向 **魔搭创空间（ModelScope Studio）**。内容以官方文档、官方仓库和可验证源码为基准。

## 安装

放到 Agent 的技能目录下即可(保持文件夹名,它需与 `SKILL.md` 的 `name` 一致):

```bash
cp -r skills/edgeone-functions   ~/.qoder-cn/skills/
cp -r skills/ms-studio-deploy   ~/.qoder-cn/skills/
```

或作为项目级技能,目标换成 `<你的项目>/.qoder/skills/`。然后重开会话或执行 `/skills reload`,用 `/skills list` 确认已加载。

## 使用

```
/edgeone-functions
/ms-studio-deploy
```

Agent 在相关场景也会自动匹配:前者涉及 `functions/`/`edge-functions/`/`node-functions/` 目录、`onRequest`、`context.env` 与全局绑定、KV、Makers Models 网关（`ai-gateway.edgeone.link`、`@makers/`）、SSE 透传、CORS、边缘函数 404/401/503/545/配置不生效;后者覆盖 Gradio、Streamlit、Docker 和静态站点的创建、Git 推送、部署、日志排查和环境变量管理，以 Studio OpenAPI 为准，也提供 `ms` CLI 和 Python SDK 用法。

## 内容

| 技能 | 文件 | 说明 |
|---|---|---|
| `edgeone-functions` | `SKILL.md` | Pages Edge（functions/ 与 edge-functions/ 同一运行时）、Pages Node/Cloud（node-functions/）与 CDN Edge Functions 的运行时判定、文件路由铁律、Edge/Node 硬限制、env 与 KV 绑定、Makers Models 网关、CORS、流式代理、本地调试与上线排障 |
| | [`references/global-deployment.md`](skills/edgeone-functions/references/global-deployment.md) | 国际站 Git、CLI 与 ZIP 发布、预览验收、社区技能索引与官方上游 |
| | `references/runtime-routing.md` | 按需加载：三个入口的目录/导出/context 对照、路由全表与静态优先、5MB·1MB·200ms 等硬限制、环境变量双形态与 KV API、Makers Models（@makers/ 模型与网关）、CLI、官方模板证据与文档链接 |
| | `references/streaming-proxy.md` | 按需加载:SSE 三种代理模式、严谨帧解析器、流末尾 terminal 事件、跨 chunk 文本过滤状态机、Chat↔Responses 协议翻译分层与丢字段清单、看门狗与取消传播 |
| | `assets/route-template.js` | 复制起手的路由骨架:env 双形态读取(context.env 优先+全局兜底)与 envBool、fail-closed 令牌门禁、Bearer/x-api-key、CORS 白名单、Makers 模型名归一化、配置探针、JSON/零缓冲透传 |
| `ms-studio-deploy` | `SKILL.md` | 魔搭创空间部署流程、运行日志、Secrets 与公开变量 |
| | `references/openapi-studio-endpoints.md` | Studio OpenAPI 接口和参数 |
| | `references/docker-templates.md` | FastAPI、Node.js、Go 等项目的 Docker 模板 |
| | `references/troubleshooting.md` | 构建和运行故障排查 |

`assets/route-template.js` 只用标准 Web API，可在正确配置 ESM 的 Node 项目中测试 OPTIONS、方法白名单、缺 env、GET/POST、坏 JSON、鉴权和 CORS；平台绑定与真实路由仍应使用 `edgeone pages dev` 验证。

魔搭技能来自官方技能仓库 `modelscope/modelscope-studio`，新版调用名为 `ms-studio-deploy`。

## 许可

未指定。使用前请先与维护者确认。
