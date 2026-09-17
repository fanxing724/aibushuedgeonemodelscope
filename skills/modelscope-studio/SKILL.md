---
name: modelscope-studio
description: 部署、调试或审查魔搭社区(ModelScope)创空间 / Studio。当涉及 studios 仓库推送、README 的 sdk/docker 前置元数据、7860 端口、/mnt/workspace 持久化、Dockerfile 与 entrypoint、Git LFS、环境变量配置、本地 docker-compose 调试,或提到魔搭、ModelScope、创空间、上线部署时使用。
---

# 魔搭创空间(ModelScope Studio)部署

## 部署模型

创空间就是一个 git 仓库 + 一份由 README 前置元数据决定的运行方式。没有流水线配置文件,构建行为全看 README 元数据和根目录 `Dockerfile`。

```bash
git clone https://www.modelscope.cn/studios/<用户>/<空间名>.git
# 改代码 → git push → 平台自动构建镜像并替换容器
```

在控制台创建空间后,把本地仓库推上去即可:

```bash
git init && git remote add origin https://www.modelscope.cn/studios/<用户>/<空间名>.git
git add -A && git commit -m "feat: init studio" && git push -u origin master
```

用带 token 的 HTTPS 地址推完之后,顺手把凭据从本地清出去:

```bash
git remote set-url origin https://www.modelscope.cn/studios/<用户>/<空间名>.git
```

## 运行时三条事实

以跑通的源码为准(`studios/fanxing724/xingbox`,Go + Fiber,`sdk: docker`):

1. **监听 7860,bind 全地址**。`EXPOSE 7860` + `app.Listen(":7860")`,平台按这个端口接流量。
2. **持久数据写在 `/mnt/workspace`**。容器随时重建,其他路径重启即丢。源码把 SQLite 和数据目录放在 `/mnt/workspace/data`,文件名以 `.` 开头(`.shares.db`),既在持久卷内又天然避开误提交。
3. **主进程用 `exec` 起**。`entrypoint.sh` 最后一行 `exec /fanxingcloud`,让应用成为 PID 1 收到 SIGTERM,平台停止和更新才干净。

## 仓库布局

```
README.md            前置元数据 = 平台配置
Dockerfile           sdk=docker 时平台构建它(必须在根)
entrypoint.sh        启动脚本
docker-compose.yml   本地/自建复用同一镜像,平台不读
static/ 或 app.py    你的应用
.gitattributes       平台模板自带 LFS 规则,留着
.gitignore           data/ *.db *.log
.dockerignore        配 COPY . . 时写上(.git、data、.env)
```

## README 元数据

平台会生成一整块头部,保留结构、只改值:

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

正文会在空间页面渲染,当项目主页写。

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
RUN apk add --no-cache curl wget ca-certificates tzdata mailcap \
 && mkdir -p /mnt/workspace/data /opt/sidecar
COPY --from=builder /out/app /app/app
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
RUN curl -fLo /opt/sidecar/agent https://example.com/agent.bin \
    || echo "WARN: sidecar fetch failed at build time; retry at startup"
EXPOSE 7860
ENV APP_DATA_DIR=/mnt/workspace/data SIDECAR_ENDPOINT="" SIDECAR_TOKEN=""
ENTRYPOINT ["/entrypoint.sh"]
```

- 换栈只改构建段:Python 用 `COPY requirements.txt ./` + `pip install -r`;Node 用 `COPY package*.json ./` + `npm ci`,再 `COPY . .` + `npm run build`。
- `CGO_ENABLED=0` 让二进制在无 glibc 的 alpine 上直接跑(源码配纯 Go 的 `modernc.org/sqlite`)。带 cgo 就换 glibc 基础镜像。
- 构建期拉外部产物(agent、模型、字体)一律加 `|| echo WARN`,失败交给 entrypoint 运行期重试,别让一次网络抖动搞挂整个镜像。
- 系统包看着多余也别删:`mailcap` 提供 `/etc/mime.types`,Go 的 `mime.TypeByExtension()` 靠它给预览响应填 Content-Type;`tzdata` 配合 `TZ`。

## entrypoint.sh

准备阶段在前、`exec` 收尾,可选进程失败只降级:

```sh
#!/bin/sh
set -e
APP_BIN="${APP_BIN:-/app/app}"
mkdir -p "${APP_DATA_DIR:-/mnt/workspace/data}"

# 可选 sidecar:没配就跳过,拉不起来也只关监控,不阻断主应用
if [ -n "$SIDECAR_ENDPOINT" ] && [ -n "$SIDECAR_TOKEN" ]; then
  [ -x /opt/sidecar/agent ] || wget -qO /opt/sidecar/agent "$SIDECAR_ENDPOINT/agent" || true
  [ -x /opt/sidecar/agent ] && chmod +x /opt/sidecar/agent \
    && /opt/sidecar/agent -e "$SIDECAR_ENDPOINT" --token "$SIDECAR_TOKEN" \
         > /var/log/sidecar.log 2>&1 &
fi

exec "$APP_BIN"
```

## 环境变量

控制台配变量,代码里读:

```sh
FOO_ENDPOINT="${FOO_ENDPOINT:-}"     # 空 → 关闭对应功能并打一行日志
```

需要保密的值(令牌、注册码、内网地址)只走控制台,给空默认值;README 和 compose 里写示例值用 `your-xxx` 这种明显占位。

## 本地跑

```bash
docker compose up --build
curl -o /dev/null -w '%{http_code}\n' localhost:7860/
```

compose 里把宿主机目录映射到同一个持久路径,行为和线上一致:

```yaml
volumes:
  - ./data:/mnt/workspace/data
environment:
  - TZ=Asia/Shanghai
```

## 上线自查

```bash
grep -n EXPOSE Dockerfile                                  # 7860
grep -rn '127\.0\.0\.1:\|localhost:' --include='*.go' --include='*.py' --include='*.ts' .
grep -rn '/mnt/workspace' . | head                         # 数据真在持久卷
tail -1 entrypoint.sh                                      # exec
ls go.sum package-lock.json uv.lock .dockerignore 2>/dev/null
grep -rniE 'oauth2:|ms-[a-z0-9-]{10,}|sk-[a-z0-9]{16,}|BEGIN [A-Z ]*PRIVATE KEY' --exclude-dir=.git .
```

然后按顺序验:push → 控制台看构建日志 → 打首页 → 匿名打一遍写接口 → 重启容器看数据是否还在。平台上拿不到容器 stdout,加一个免鉴权只读的 `/health` 返回版本和配置就绪状态,能把"没起来"和"起来了但报错"分开。

## 故障对照

| 现象 | 原因 | 改法 |
|---|---|---|
| 页面白屏 / 502 | 端口不是 7860、只绑 127.0.0.1、主进程启动即退出 | `EXPOSE 7860` + bind `:7860`;entrypoint 用 `exec`;加 `/health` 定位 |
| 构建直接失败 | 元数据块被改坏、`Dockerfile` 不在根、构建期下载没容错 | 保留平台生成头部只改值;下载行加 `\|\| echo WARN` |
| 重启后数据消失 | 写在了非 `/mnt/workspace` 路径 | 数据目录与 DB 全部迁到 `/mnt/workspace/...` |
| 停止/更新卡住后被强杀 | 主进程不是 PID 1 | `exec` 启动主进程 |
| 预览文件变成下载 | 缺 `/etc/mime.types`,MIME 探测返回空 | 运行镜像装 `mailcap` |
| 推大文件失败 / 仓库暴涨 | LFS 规则没了 | 保留 `.gitattributes`,大扩展名走 LFS |
| 空间被塞满、文件被删 | 写接口没有守卫,公网可匿名调用 | 上传/删除/改名类接口加鉴权中间件 |
