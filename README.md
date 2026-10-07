# AI 不会部署系列 · Agent 技能包

两个面向编码 Agent 的 SKILL.md 技能：一个面向 **EdgeOne 国际版 Pages Functions**，一个面向 **魔搭创空间（ModelScope Studio）**。内容以官方文档、官方仓库和可验证源码为基准。

## 安装

放到 Agent 的技能目录下即可(保持文件夹名,它需与 `SKILL.md` 的 `name` 一致):

```bash
cp -r skills/edgeone-functions   ~/.qoder-cn/skills/
cp -r skills/modelscope-studio   ~/.qoder-cn/skills/
```

或作为项目级技能,目标换成 `<你的项目>/.qoder/skills/`。然后重开会话或执行 `/skills reload`,用 `/skills list` 确认已加载。

## 使用

```
/edgeone-functions
/modelscope-studio
```

Agent 在相关场景也会自动匹配:前者涉及 `functions/` 目录、`onRequest`、`context.env`、SSE 透传、CORS、边缘函数 404/401/配置不生效;后者涉及 studios 仓库推送、README 的 `sdk: docker` 元数据、7860 端口、`/mnt/workspace` 持久化、Dockerfile 与 entrypoint、LFS、docker-compose 本地调试。

## 内容

| 技能 | 文件 | 说明 |
|---|---|---|
| `edgeone-functions` | `SKILL.md` | Pages Edge、Pages Node/Cloud 与 CDN Edge Functions 的运行时判定、路由/handler、env、CORS、流式代理、本地调试与上线排障 |
| | `references/runtime-routing.md` | 按需加载：国际版 Pages Edge、Pages Node/Cloud、CDN Edge Functions 的目录、入口和运行时选择 |
| | `references/streaming-proxy.md` | 按需加载:SSE 解析与输出、流末尾 terminal 事件、跨 chunk 文本过滤状态机、协议翻译分层与丢字段清单 |
| | `assets/route-template.js` | 复制起手的路由骨架:env 严格读取(缺配置即报错,无硬编码默认值)、配置探针、CORS 白名单、方法白名单、JSON/零缓冲透传 |
| `modelscope-studio` | `SKILL.md` | 单文件:部署模型、运行时三条事实、仓库布局、README 元数据、Dockerfile 与 entrypoint 可直接抄的代码块、环境变量、本地跑、grep 自查、故障对照表 |

`assets/route-template.js` 只用标准 Web API，可在正确配置 ESM 的 Node 项目中测试 OPTIONS、方法白名单、缺 env、GET/POST、坏 JSON、鉴权和 CORS；平台绑定与真实路由仍应使用 `edgeone pages dev` 验证。

`modelscope-studio` 里的 entrypoint 片段同样实测过:无 sidecar 配置时正常 `exec` 启动;sidecar 拉不到只降级、不阻断主应用。

## 许可

未指定。使用前请先与维护者确认。
