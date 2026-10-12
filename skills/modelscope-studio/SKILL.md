---
name: modelscope-studio
description: 部署、调试或审查魔搭社区(ModelScope,modelscope.cn)创空间 / Studio。当涉及 studios 仓库推送与访问令牌认证、README 的 sdk/docker 前置元数据、ms_deploy.json 快速部署、7860 端口、/mnt/workspace 持久化、Dockerfile 与 entrypoint、Git LFS、环境变量配置、本地 docker-compose 调试,或提到魔搭、ModelScope、创空间、Studio、上线部署时使用。
---

# 魔搭创空间(ModelScope Studio)部署

创空间本质是一个 git 仓库(快速部署模式下是一个上传文件夹)+ 一份配置决定的运行方式,平台据此构建镜像并替换容器。没有 CI 流水线文件,构建行为全看 README 前置元数据(或 `ms_deploy.json`)和根目录 `Dockerfile`。

## 两种交付方式

| 方式 | 触发 | 配置载体 | 适合 |
|---|---|---|---|
| **Git 模式(经典)** | 创建空间后向 studios 仓库 push | README 顶部 YAML frontmatter + 根 `Dockerfile` | 持续迭代、要版本历史 |
| **快速部署(Programmatic Studio)** | 控制台「创建创空间 → 快速部署创建」,上传项目文件夹 | 根 `ms_deploy.json` | 一次性交付、AI 助手批量部署 |

两种方式运行时要求完全相同(端口、持久路径、单容器)。

## Git 模式:仓库与认证

```bash
git clone https://www.modelscope.cn/studios/<用户>/<空间名>.git
# 改代码 → git push → 平台自动构建镜像并替换容器
```

首次推送初始化:

```bash
git init && git remote add origin https://www.modelscope.cn/studios/<用户>/<空间名>.git
git add -A && git commit -m "feat: init studio" && git push -u origin master
```

认证要点(最常见的卡点):

- push 走 HTTPS,**密码不是登录密码,而是「访问令牌」**:个人中心 → 访问令牌 → 新建「写」权限令牌,用法与 Hugging Face Access Token 一致。
- 免交互一次性推送可把令牌放进 URL,**推完立刻把凭据从 remote 清掉**:

```bash
git remote set-url origin https://<用户名>:<访问令牌>@www.modelscope.cn/studios/<用户>/<空间名>.git
git push -u origin master
git remote set-url origin https://www.modelscope.cn/studios/<用户>/<空间名>.git
```

## 运行时四条事实(以跑通的源码为准)

参考 `studios/fanxing724/xingbox`(Go + Fiber,`sdk: docker`,已上线):

1. **监听 7860,bind 全地址**。`EXPOSE 7860` + `app.Listen(":7860")`(等价 `0.0.0.0:7860`),平台按这个端口接流量;只绑 127.0.0.1 必 502。
2. **持久数据写在 `/mnt/workspace`**。该路径是 NFS 网络盘,容器重建后保留;其他路径(含 `/`、`/root`、`/opt`)随容器重置。实证把 SQLite 放在 `/mnt/workspace/data/.shares.db`,以 `.` 开头命名既在持久卷内又天然避开误提交。
3. **主进程用 `exec` 起**。`entrypoint.sh` 最后一行 `exec /your-app`,让应用成为 PID 1 收到 SIGTERM,平台停止和更新才不会被强杀。
4. **前后端合并进一个容器**。平台只接 7860 一个端口,不支持 sidecar 网络;静态文件由后端直接 serve 或构建阶段拷进镜像。

## 仓库布局

```text
README.md            前置元数据 = 平台配置(Git 模式)
ms_deploy.json       快速部署模式的配置(二选一,见下节)
Dockerfile           sdk=docker 时平台构建它(必须在根)
entrypoint.sh        启动脚本(可选)
docker-compose.yml   本地/自建复用同一镜像,平台不读
static/ 或 app.py    你的应用
.gitattributes       平台模板自带 LFS 规则,留着
.gitignore           data/ *.db *.log
.dockerignore        配 COPY . . 时写上(.git、data、.env)
```

## README 元数据(Git 模式)

平台创建空间时会生成一整块头部,**保留结构、只改值**,缩进和空值形态不要动(docker 空间实证可用):

```yaml
---
sdk: docker            # docker=自己写 Dockerfile;gradio/streamlit/static 用 app_file 指向入口
sdk_version: latest
app_file: ""
domain:
tags:
-
datasets:
  evaluation:
  test:
  train:
models:
license: Apache License 2.0
---
```

- 四种 sdk:`docker` / `gradio` / `streamlit` / `static`;后三种还要用 `app_file` 指向入口(如 `app.py`)。
- `license` 在 docker 空间按模板原样即可;gradio/streamlit 空间若校验报错,按设置页许可证选项同步(常见要求 `apache-2.0` 小写形式)。
- 正文 Markdown 会渲染在空间页面,当项目主页写。

## ms_deploy.json(快速部署模式)

在项目根放 `ms_deploy.json`,控制台选「快速部署创建」上传文件夹即可,无需自己管 git:

```json
{
  "$schema": "https://modelscope.cn/api/v1/studios/deploy_schema.json",
  "sdk_type": "docker",
  "resource_configuration": "platform/2v-cpu-16g-mem",
  "port": 7860
}
```

| 字段 | 说明 |
|---|---|
| `sdk_type` | `docker` / `gradio` / `streamlit` / `static` |
| `sdk_version` | SDK 版本,gradio 类型必填(如 `5.29.0`) |
| `base_image` | 基础镜像,gradio/streamlit 类型必填(如 `ubuntu22.04-py311-torch2.3.1-modelscope1.31.0`) |
| `resource_configuration` | 资源档位,必填 |
| `port` | docker 类型必填,固定 7860 |
| `environment_variables` | 可选,环境变量列表 |

资源档位(以控制台实际展示为准):免费 CPU 档 `platform/2v-cpu-16g-mem`(2vCPU/16G);GPU 档形如 `xgpu/8v-cpu-32g-mem-16g`,需先申请加入「xGPU Playground」组织。

## Dockerfile

多阶段,运行镜像只留产物:

```dockerfile
FROM golang:1.23-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./          # 先装依赖再拷源码,吃到层缓存
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/app .

FROM alpine:latest
RUN apk add --no-cache ca-certificates tzdata mailcap \
 && mkdir -p /mnt/workspace/data
COPY --from=builder /out/app /app/app
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENV TZ=Asia/Shanghai
EXPOSE 7860
ENTRYPOINT ["/entrypoint.sh"]
```

- 换栈只改构建段:Python 用 `COPY requirements.txt ./` + `pip install --no-cache-dir -r`;Node 用 `COPY package*.json ./` + `npm ci`,再 `COPY . .` + `npm run build`,运行阶段 `CMD ["node","server.js"]`。
- `CGO_ENABLED=0` 让纯 Go 二进制在无 glibc 的 alpine 直接跑(实证用纯 Go 的 `modernc.org/sqlite`);带 cgo 就换 glibc 基础镜像(如 debian-slim)。
- 构建期确需拉外部产物(模型、字体、CLI)时加 `|| echo WARN`,失败交给 entrypoint 运行期重试,别让一次网络抖动搞挂整个镜像;**但应用本体必须在镜像内,不能依赖运行期下载才起得来**。
- 系统包看着多余也别删:`mailcap` 提供 `/etc/mime.types`,Go 的 `mime.TypeByExtension()` 靠它给预览响应填 Content-Type;`tzdata` 配合 `TZ`(alpine 默认不带时区数据);`ca-certificates` 是 HTTPS 请求的前提。

## entrypoint.sh

准备阶段在前、`exec` 收尾,保持短小:

```sh
#!/bin/sh
set -e
mkdir -p "${APP_DATA_DIR:-/mnt/workspace/data}"

# 需要运行期初始化的工作(目录权限、迁移、缓存预热)放这里;
# 必须失败才阻断启动的命令直接写,可降级的命令末尾加 || true。

exec "${APP_BIN:-/app/app}"
```

## 环境变量

控制台空间设置里配变量,代码里读,给空默认值:

```sh
FOO_ENDPOINT="${FOO_ENDPOINT:-}"     # 空 → 关闭对应功能并打一行日志
```

需要保密的值(令牌、注册码、内网地址)只走控制台环境变量;README 和 compose 里写示例值用 `your-xxx` 这种明显占位,绝不写真值。

## 本地跑

```bash
docker compose up --build
curl -o /dev/null -w '%{http_code}\n' localhost:7860/
```

compose 里把宿主机目录映射到同一个持久路径,行为和线上一致:

```yaml
services:
  app:
    build: .
    ports:
      - "7860:7860"
    volumes:
      - ./data:/mnt/workspace/data
    environment:
      - TZ=Asia/Shanghai
    restart: unless-stopped
```

## 上线自查

```bash
grep -n EXPOSE Dockerfile                                  # 7860
grep -rn '127\.0\.0\.1:\|localhost:' --include='*.go' --include='*.py' --include='*.ts' --include='*.js' .
grep -rn '/mnt/workspace' . | head                         # 数据真在持久卷
tail -1 entrypoint.sh                                      # exec
ls go.sum package-lock.json uv.lock .dockerignore 2>/dev/null
grep -rniE 'oauth2:|ms-[a-z0-9-]{10,}|sk-[a-z0-9]{16,}|BEGIN [A-Z ]*PRIVATE KEY' --exclude-dir=.git .
```

然后按顺序验:push(或快速部署上传) → 控制台看构建日志 → 打首页 → 匿名打一遍写接口 → 重启容器看数据是否还在。平台上拿容器 stdout 不方便,加一个免鉴权只读的 `/health` 返回版本和配置就绪状态,能把「没起来」和「起来了但报错」分开。

## 故障对照

| 现象 | 原因 | 改法 |
|---|---|---|
| 页面白屏 / 502 | 端口不是 7860、只绑 127.0.0.1、主进程启动即退出、前后端分了两个服务 | `EXPOSE 7860` + bind `:7860`;entrypoint 用 `exec`;前后端合进一个容器;加 `/health` 定位 |
| git push 403/要密码 | 用了登录密码或令牌无写权限 | 用「访问令牌」当密码,确认是写权限令牌;令牌失效就重建 |
| 构建直接失败 | 元数据块被改坏、`Dockerfile` 不在根、构建期下载没容错 | 保留平台生成头部只改值;下载行加 `\|\| echo WARN`;docker 类型核对 `ms_deploy.json` 的 port=7860 |
| 重启后数据消失 | 写在了非 `/mnt/workspace` 路径 | 数据目录与 DB 全部迁到 `/mnt/workspace/...` |
| 停止/更新卡住后被强杀 | 主进程不是 PID 1 | `exec` 启动主进程 |
| 预览文件变成下载 | 缺 `/etc/mime.types`,MIME 探测返回空 | 运行镜像装 `mailcap` |
| 推大文件失败 / 仓库暴涨 | LFS 规则没了 | 保留 `.gitattributes`,大扩展名走 LFS |
| 空间被塞满、文件被删 | 写接口没有守卫,公网可匿名调用 | 上传/删除/改名类接口加鉴权中间件 |
| GPU 档选不到 | 未加入 xGPU 计划 | 先申请加入「xGPU Playground」组织再选 xgpu 档位 |
