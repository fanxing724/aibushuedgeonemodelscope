# AI 不会部署系列 · Agent 技能包

两个面向编码 Agent 的 SKILL.md 技能:一个教写 **EdgeOne Pages 边缘函数**,一个教部署 **魔搭创空间(ModelScope Studio)**。内容都以**实际跑通的源码**为基准整理,官方文档提及但源码未验证的写法在文中标 `【未证实】`。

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
| `edgeone-functions` | `SKILL.md` | 运行时模型、路由约定、handler 与 context、env 配置、响应写法、CORS、本地测试、上线自查、通用坑 |
| | `references/streaming-proxy.md` | 按需加载:SSE 解析与输出、流末尾 terminal 事件、跨 chunk 文本过滤状态机、协议翻译分层与丢字段清单 |
| | `assets/route-template.js` | 复制起手的路由骨架:env 严格读取(缺配置即报错,无硬编码默认值)、配置探针、CORS 白名单、方法白名单、JSON/零缓冲透传 |
| `modelscope-studio` | `SKILL.md` | 单文件:部署模型、运行时三条事实、仓库布局、README 元数据、Dockerfile 与 entrypoint 可直接抄的代码块、环境变量、本地跑、grep 自查、故障对照表 |

`assets/route-template.js` 的 12 条分支已在 Node 18+ 下实跑验证(OPTIONS 预检、方法白名单、缺 env 报错、GET/POST、坏 JSON、鉴权三态、CORS 命中回显与非命中不回显)。它只用标准 Web API,所以**不需要部署到 EdgeOne 就能测试**——这也是技能里反复强调的本地测试打法。

`modelscope-studio` 里的 entrypoint 片段同样实测过:无 sidecar 配置时正常 `exec` 启动;sidecar 拉不到只降级、不阻断主应用。

## 许可

未指定。使用前请先与维护者确认。
