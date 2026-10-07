# 运行时与路由选择

EdgeOne 公开材料中的“函数”至少包含三套模型。开始开发、迁移目录或修复 404 前先完成本页判定。

## 1. Pages Edge Functions：经典 `functions/`

官方 Pages Functions 文档使用项目根目录 `/functions`，由文件结构生成路由，并提供：

- `onRequest` 与 `onRequestGet/Post/Put/Patch/Delete/Head/Options` 命名导出。
- `context.request`、`context.params`、`context.env`、`context.waitUntil`。
- `[id].js` 动态段、`[[path]].js` catch-all、目录 `index.js`。
- ES6 与标准 Web/Service Worker API；`request.eo` 为 EdgeOne 扩展。
- CLI 流程：`edgeone pages init`、`edgeone pages link`、`edgeone pages dev`。

适合低延迟 HTTP 处理、鉴权、轻量代理、地理信息、KV/AI 绑定和 Web Streams。不要使用 `fs`、Node 内置模块或依赖 Node 原生扩展的包。

## 2. Pages Edge/Node 双运行时：新模板目录

2026 年官方仓库出现了按运行时拆分的目录：

```text
edge-functions/       # Edge Functions
cloud-functions/      # Node.js Cloud Functions
node-functions/       # 部分框架模板采用此名称
```

官方 `pages-blob-template` 同时使用 `edge-functions/` 和 `cloud-functions/`，并采用默认导出的 `onRequest(context)`；`next-mix-render-template` 使用 `edge-functions/` 与 `node-functions/`。因此：

- 不要只根据产品名猜目录，也不要批量重命名旧项目。
- 新项目以当前 CLI 脚手架和目标模板为准。
- 现有项目沿用同目录下成功运行的入口、上下文和构建设置。
- 需要 Node 包、Express/Koa、文件或 Node API 时选择 Node/Cloud Functions。
- 需要边缘位置、Web API 和最小冷启动时选择 Edge Functions。

Node/Cloud Functions 的上下文字段与 Edge Functions 不完全相同。官方模板示例包含 `uuid`、`clientIp`、`geo`、`region`；使用前按当前类型定义或模板确认，不把这些字段反推到经典 `functions/`。

## 3. EdgeOne CDN Edge Functions

官方 `TencentEdgeOne/edgefunctions-examples` 使用：

```js
addEventListener('fetch', event => {
  event.respondWith(handleRequest(event.request));
});
```

它通过 CDN 站点上的触发规则运行，不使用 Pages 的文件路由或 `onRequest(context)`。迁移到 Pages 时必须改入口、路由和配置注入；反向迁移同理。

## 4. 共享代码与路由暴露

经典 `functions/` 中每个可识别函数文件都可能生成路由。共享模块放哪里取决于当前构建器和模板：

- 优先沿用项目现有成功范式。
- 无已验证范式时，把共享模块放函数目录外，并通过相对路径导入；部署前用 `edgeone pages dev` 验证打包。
- 不复制大量 helper 到每条路由；复制会造成安全修复漂移。
- 不假设 `_` 前缀必然排除路由，除非当前官方文档或本地脚手架已验证。

已运行的经典 `functions/` 项目也是有效的项目级证据：如果它已使用 `functions/_lib/` 和相对导入，应保留该形式。某些已验证的经典项目同时导出 `export function onRequest(...)` 与 `export default onRequest`；这是项目兼容策略，不应无条件推广到新 `edge-functions/` 模板。

## 5. 直接上传的压缩包根目录

直接上传项目 ZIP 时，压缩包首层应直接是 `index.html`、`functions/` / `edge-functions/`、`package.json` 等项目文件。不要生成 `project-name/index.html` 这种多一层包装的结构。交付前执行 `unzip -l artifact.zip`，并确认路由目录位于首层。

## 6. 证据优先级

平台能力会变化，按以下优先级作判断：

1. 当前项目由 `edgeone pages init` 生成的结构及本地 `pages dev` 行为。
2. EdgeOne Pages 官方文档：<https://edgeone.ai/document/162227908259442688>
3. 官方 `TencentEdgeOne/pages-templates` 中与目标运行时相同的近期模板。
4. 官方专项仓库，如 `pages-blob-template`、`mcp-geo`、`express-template`、`next-mix-render-template`。
5. `TencentEdgeOne/edgefunctions-examples` 仅用于 CDN Edge Functions；不要把其入口直接套到 Pages。

若文档与新模板冲突，保留现有可运行结构，并做最小探针部署；在结果明确前不要把某一套目录写成全局唯一规则。
