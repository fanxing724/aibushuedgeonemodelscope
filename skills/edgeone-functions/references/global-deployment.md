# EdgeOne 国际版部署

适用于 EdgeOne Makers 国际站。部署前确认项目、Workspace、来源分支或构建产物，以及 Preview 或 Production 环境。生产分支以项目配置为准。

## 选择部署入口

| 项目来源 | 部署方式 | 预览方式 |
|---|---|---|
| 已关联 Git 的项目 | 在 Makers 设置仓库根目录、构建命令、输出目录和生产分支。推送触发云端构建 | 推到配置允许的开发分支，使用对应部署记录的预览链接 |
| 本地交付或自建 CI | 在本地构建后，用控制台 Direct Upload 或 CLI 上传目录或 ZIP | 控制台选 Preview，或 CLI 显式传 `-e preview` |
| 新项目的临时演示 | 需要匿名演示时，按官方技能核对 CLI、匿名上传资格和认领流程 | 使用 CLI 返回的完整临时链接。链接可能带访问凭据，仅私下交付 |

Direct Upload 项目与 Git 集成项目的发布入口不同。要将一个 Direct Upload 项目迁到 Git 集成，官方文档要求新建 Git 集成项目。 [部署生命周期](https://pages.edgeone.ai/document/deployment-overview) · [Direct Upload](https://pages.edgeone.ai/document/direct-upload)

## CLI 与工作区

优先使用 `edgeone makers` 命名空间。旧项目里的 `edgeone pages` 命令处于兼容期。先核对本地版本与参数，按需执行登录、关联与联调。

```sh
edgeone -v
edgeone makers deploy --help
edgeone login --site global
edgeone whoami
edgeone makers link
edgeone makers dev
```

`link` 会在项目根写入 `.edgeone/project.json`。浏览器登录后若要更新已有 Direct Upload 项目，先在正确的项目目录核对关联的项目和 Workspace；显式改项目名可能覆盖关联带来的目标选择。CI Token 绑定创建它的 Workspace，部署前核对 CI Secret 所属站点和 Workspace。保持令牌、环境文件和带签名预览链接在本地或授权渠道内。 [CLI 文档](https://pages.edgeone.ai/document/edgeone-cli) · [官方部署技能](https://github.com/TencentEdgeOne/edgeone-makers-tools/blob/main/codex/makers-deploy.md)

完成国际站登录并核对 Workspace 后，可上传已构建目录做预览。本机旧版 CLI 的 deploy 帮助把 `--site` 标为匿名部署参数，已登录时以登录站点和实际 Workspace 为准。项目名称参数可在不存在同名项目时创建新项目，执行前要核实目标。按本机 CLI 帮助选择是否加 `--json`。生产发布时显式选择 `-e production`。

```sh
edgeone makers deploy ./dist -n my-pages-project -e preview
```

## 手动上传包

1. 按项目锁文件安装依赖并执行构建，确认实际输出目录。控制台 Direct Upload 不执行安装或构建。
2. 静态首页项目把 `index.html` 和静态资源放在包根。需要函数时，把对应目录放在同一层。控制台英文文档列出 `edge-functions/` 和 `cloud-functions/`，已有项目沿用经实际发布验证的目录。手工构建后走 CLI 时，如函数需要项目的 `package.json`，也放进输出目录。
3. 需要 `edgeone.json` 时放在包根。控制台 Direct Upload 文档只列出 `redirects`、`rewrites` 和 `headers`，构建配置应在上一步完成。
4. 先检查待上传目录，再从里面打包。用 `unzip -l` 核对首页与函数目录没有被额外套入一层，并检查包中没有本地凭据。

[Direct Upload](https://pages.edgeone.ai/document/direct-upload) · [edgeone.json](https://pages.edgeone.ai/document/edgeone-json) · [函数目录与运行时](runtime-routing.md)

## 发布后查看

- 记录项目、环境、部署 ID、来源提交或产物；先开部署专属链接检查首页、静态资源和直接访问的子路径。
- 验证一个真实 API 路由的状态码、Content-Type 和预期响应。函数 404 或返回 HTML 时，查包根、文件路由和同名静态资源；构建失败查构建日志，函数异常查运行日志。
- 预览链接 401 时，优先确认链接签名是否完整、是否过期，以及对应部署是否还能访问。生产发布后用正式域名复测。
- 如需恢复旧版本，先确认旧部署在控制台的状态。官方文档说明过期部署可重新部署，恢复后按同样的路由验收。

[部署生命周期](https://pages.edgeone.ai/document/deployment-overview) · [函数排障](../SKILL.md#8-部署与排障清单)

## 社区索引与上游

| 来源 | 用途 |
|---|---|
| [skills.sh](https://www.skills.sh/tencentedgeone/edgeone-makers-tools) · [SkillsMP](https://skillsmp.com/creators/tencentedgeone/edgeone-makers-tools) | 发现社区收录的名称。目录可同时显示历史技能名，安装入口以官方仓库为准 |
| [TencentEdgeOne/edgeone-makers-tools](https://github.com/TencentEdgeOne/edgeone-makers-tools) | 当前官方聚合入口。优先查 `makers-deploy`、`makers-cli`、`makers-frameworks` 和 `makers-recipes` |
| [TencentEdgeOne/edgeone-pages-plugin](https://github.com/TencentEdgeOne/edgeone-pages-plugin/blob/main/skills/edgeone-pages/SKILL.md) | Pages 插件形态的开发与部署指南。维护旧项目时可对照 |
| [EdgeOne Makers 官方安装文档](https://pages.edgeone.ai/document/skills) | 确认受支持的安装方式和当前技能入口 |
