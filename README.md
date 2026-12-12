<picture>
  <source media="(prefers-color-scheme: light)" srcset="./docs/project-cover/cover.light.png">
  <img src="./docs/project-cover/cover.png" alt="AI 不会部署 · Agent 技能包 项目封面" width="100%">
</picture>

# AI 不会部署系列 · Agent 技能包

让编码 Agent 帮你把前端、API 或 AI 应用部署到 **EdgeOne 国际版（Makers）** 或 **魔搭创空间（ModelScope Studio）**。每个技能目录包含 `SKILL.md` 和按需读取的参考资料。

| 技能 | 适用场景 |
|---|---|
| [`edgeone-functions`](skills/edgeone-functions/SKILL.md) | 用 Git、CLI 或 ZIP 发布到 EdgeOne 国际站，验证预览和正式站点，开发和排查 Edge、Node 与 CDN 函数 |
| [`ms-studio-deploy`](skills/ms-studio-deploy/SKILL.md) | 在魔搭创空间部署 Gradio、Streamlit、Docker 或静态站点，更新服务、查看日志、管理 Secrets 和公开变量 |

## 安装

克隆仓库后，在仓库根目录运行。复制整个技能文件夹，以便 Agent 能读取参考资料和模板。

**Codex**

```bash
mkdir -p ~/.codex/skills
cp -r skills/edgeone-functions skills/ms-studio-deploy ~/.codex/skills/
```

**Qoder CN**

```bash
mkdir -p ~/.qoder-cn/skills
cp -r skills/edgeone-functions skills/ms-studio-deploy ~/.qoder-cn/skills/
```

Qoder 项目级安装可将目标目录改为项目中的 `.qoder/skills/`。安装后重开 Agent 会话。魔搭技能的旧目录名为 `modelscope-studio`，升级时可以先将旧目录移出技能搜索路径，避免同时加载两套部署说明。

## 使用示例

在对话中指定平台和任务，或直接给出技能名。

- 用 `edgeone-functions` 把现有项目部署到 EdgeOne 国际版的 Preview 环境，并验证首页和 API 路由。
- 用 `edgeone-functions` 检查静态站点 ZIP 的目录结构，整理成可手动上传的文件。
- 用 `ms-studio-deploy` 更新已有的 Docker 创空间，查看构建和运行日志，确认应用已启动。

## 参考资料

| 平台 | 文件 | 内容 |
|---|---|---|
| EdgeOne | [国际版部署指南](skills/edgeone-functions/references/global-deployment.md) | Git、CLI、ZIP、Workspace、预览验收与社区技能索引 |
| EdgeOne | [运行时与路由](skills/edgeone-functions/references/runtime-routing.md) | Edge、Node、CDN 函数的目录、路由、环境变量、KV 和 Makers Models |
| EdgeOne | [流式代理](skills/edgeone-functions/references/streaming-proxy.md) | SSE 透传、结束事件、超时与取消传播 |
| EdgeOne | [路由模板](skills/edgeone-functions/assets/route-template.js) | 使用标准 Web API 的鉴权、CORS 和流式代理示例 |
| 魔搭 | [OpenAPI 接口](skills/ms-studio-deploy/references/openapi-studio-endpoints.md) | 创空间部署、日志、Secrets 和公开变量接口 |
| 魔搭 | [Docker 模板](skills/ms-studio-deploy/references/docker-templates.md) | FastAPI、Node.js、Go 等项目的容器配置 |
| 魔搭 | [故障排查](skills/ms-studio-deploy/references/troubleshooting.md) | 定位构建与运行错误 |

EdgeOne 部署流程参考 [Makers 官方技能](https://github.com/TencentEdgeOne/edgeone-makers-tools) 和 [国际站文档](https://pages.edgeone.ai/document/skills)。魔搭技能来自官方技能包 `modelscope/modelscope-studio`，调用名为 `ms-studio-deploy`。

## 许可

本仓库未指定统一许可。使用前请先与维护者确认。
