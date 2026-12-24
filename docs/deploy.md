# 部署与恢复

## 适用范围

这里给出一台主机、一个服务实例、一个本地持久卷的部署方式。Go 二进制内嵌 Web 产物，数据库保存项目、图层、图片、讨论、账号和操作记录。SQLite 使用 WAL。不要把数据目录放在 NFS、SMB 等跨主机共享文件系统上，也不要启动多副本写同一数据目录。参见 [SQLite WAL 工作方式与限制](https://www.sqlite.org/wal.html)。

每次保存完整保留文档和原型副本。图像多或频繁保存时，按实际版本体积规划磁盘和备份窗口。数据库和备份包含私密文档与密码摘要，部署时使用受访问控制的加密磁盘和加密备份存储。操作历史保存在同一数据库，具有主机或数据库管理权限的人员可以读取和修改数据。更严格的合规场景需要独立审计存储和访问管控。

## 本机启动

使用 Docker Engine、BuildKit 和 Compose v2。以下命令在项目根目录执行。仅首次创建环境文件时复制示例，保留已有配置。

```sh
umask 077
test -e .env || cp .env.example .env
docker compose config --quiet
docker compose up -d --build --wait
curl --fail http://127.0.0.1:7821/healthz
```

打开 [本机工作空间](http://127.0.0.1:7821)。本机示例默认开放注册，服务只在宿主机回环地址发布。默认使用命名卷 `forma-data`，重新创建容器仍会使用同一卷。固定部署目录名或设置 `COMPOSE_PROJECT_NAME`，避免切换 Compose 项目后误连新卷。不要使用会删除数据卷的清理命令。卷行为见 [Docker Volumes](https://docs.docker.com/engine/storage/volumes/)。

容器进程使用 UID/GID 65532、只读根文件系统、无额外 Linux capabilities。若改成宿主目录挂载，预先创建并仅授权该 UID 写入。镜像构建使用 Node 24、Go 1.27、CGO 和 Debian Bookworm。正式发布前固定已验证的镜像摘要，记录代码提交、部署配置、数据库版本和备份位置。

| 配置 | 用途 |
| --- | --- |
| `FORMA_ORIGIN` | 用户实际访问的完整来源，含协议、域名及非默认端口。不可带路径或末尾斜杠。 |
| `FORMA_REGISTRATION_CODE` | 团队共享注册码。HTTPS 来源至少 16 字节，建议用密码管理器生成独立随机值并定期轮换。 |
| `FORMA_PORT` | Compose 发布到宿主回环地址的端口，默认 7821。变更后同步修正来源或代理配置。 |
| `FORMA_DB_FILE` | Compose 在数据卷内使用的文件名，默认 `forma.db`。恢复时可切换到新文件。 |
| `FORMA_ADDR` | 直接运行二进制时绑定的监听地址，默认 `127.0.0.1:7821`。容器内固定监听 `0.0.0.0:7821`。 |
| `FORMA_DB` | 直接运行二进制时数据库文件路径，默认 `data/forma.db`。容器内由 Compose 生成。 |

## 旧版升级

数据库结构版本为 3。升级前先通知成员保存工作，暂停写入并备份，保留旧版本程序、部署配置和加密备份。新程序首次打开数据库会在事务中升级旧表，增加协作文档、画布、角色评审和图片数据。不要让两个版本同时操作当前库。回退时用旧版程序和升级前备份，单独保留新版数据库以核对期间新写入的内容。

有上个版本的本地可执行文件时，先运行 `node scripts/verify-upgrade.mjs /path/to/previous/forma` 演练。备份频率应覆盖实时编辑写入。磁盘容量需计入图片、协作日志、WAL 和所有历史快照。请参考[暂存图片回收](media.md)预览超过七天的未引用图片，再决定是否执行清理。

## HTTPS 和代理

建议通过团队 VPN 或受控网络提供服务。在同一宿主机上用反向代理终止 TLS。先将 `.env` 的 `FORMA_ORIGIN` 设为实际来源，例如 `https://forma.example.com`，填写私密注册码，然后重新执行 `docker compose up -d --wait`。修改注册码只影响后续注册，不能撤销现有账号的权限。不得把 `.env`、令牌和备份提交到版本库。

下面的 Caddyfile 适用于代理直接运行在宿主机的情况。以实际域名替代示例域名并配置 DNS。证书签发条件见 [Caddy Automatic HTTPS](https://caddyserver.com/docs/automatic-https)，转发选项见 [Caddy reverse_proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)。

```caddyfile
forma.example.com {
    reverse_proxy 127.0.0.1:7821
}
```

- 项目实时更新依赖 `/api/projects/{id}/stream`。请关闭事件流缓冲和缓存，允许长连接，读超时至少 60 秒。可在两个独立浏览器中用不同账号同时编辑一段文字验证代理转发。服务端约每 42 秒主动续连。
- 保留原始 Host、Origin、Authorization、Cookie 和 MCP 请求头。浏览器写操作会核对来源。HTTPS 来源下会话 Cookie 仅通过安全连接发送。
- 服务挂在域名根路径。代理应允许最大 8 MiB 的请求和至少 60 秒的响应时间。关闭 API 和 MCP 的共享缓存。任何分享请求路径都可能携带机密，应脱敏代理、监控和跟踪日志。
- 登录与注册在单进程内限流。反向代理后的请求共用代理 IP 配额，详见 [API 限制](api.md)。在网关按真实客户端增加速率、并发、请求体和资源限制，避免暴露原始端口。
- 对外使用 `curl --fail https://forma.example.com/healthz` 验证来源和证书。容器内的 `/app/forma-admin health` 直接请求服务并携带正确 Host，只探测应用和数据库连接，不能代替公网 TLS 或写入测试。

## 在线备份

使用 [SQLite Online Backup API](https://www.sqlite.org/backup.html) 从一致的读事务复制已提交状态，包含尚未写回主文件的 WAL 数据。复制结束会检查数据库完整性、外键和结构版本。运行时需在数据卷中预留至少一个数据库副本和并发写入期间 WAL 增长所需的空间。不要直接复制运行中的主数据库文件。

下面的脚本在宿主机保存带时间戳的备份。示例目录应替换为受保护的独立备份目录。命令失败时不要使用 `.partial` 文件。按团队能接受的数据丢失窗口安排定时任务，监控任务退出码和最近一次成功时间，并定期演练恢复。

```sh
set -eu
umask 077
backup_dir="$HOME/forma-backups"
mkdir -p "$backup_dir"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="$backup_dir/forma-$stamp.db"
test ! -e "$file"
docker compose exec -T forma /app/forma-admin backup > "$file.partial"
test -s "$file.partial"
mv "$file.partial" "$file"
```

使用二进制部署时，在同一工作目录设置服务使用的 `FORMA_DB`，将备份命令替换为 `bin/forma-admin backup > "$file.partial"`。标准输出为原始 SQLite 文件，不要合并错误输出。建议为每份备份生成并独立保管完整性校验记录。

## 恢复与回滚

请只恢复可信来源的备份。恢复会检查 SQLite 完整性、外键和结构版本，要求目标文件及同名数据库辅助文件均不存在。为避免重新启用已撤销凭证，恢复工具会清空所有会话、MCP 令牌与分享链接。账号密码、成员授权、文档、批注和历史将回到备份时刻。恢复后先在隔离网络中复核备份后的成员移除、权限变更与账号安全事件，再重新开放访问。

1. 暂停业务写入，先为现状做一份独立备份。记录当前 `FORMA_DB_FILE` 和镜像版本。
2. 将 `file` 设置为选定的可信备份，恢复到数据卷中的新文件。以下命令使用本地已有镜像，不覆盖现用数据库。

```sh
docker compose stop forma
docker compose run --rm --no-deps -T --entrypoint /app/forma-admin forma restore /data/recovered.db < "$file"
```

3. 成功后将 `.env` 的 `FORMA_DB_FILE` 改为 `recovered.db`，运行 `docker compose up -d --wait`。直接运行二进制时用 `bin/forma-admin restore data/recovered.db < "$file"`，然后设置 `FORMA_DB=data/recovered.db` 再启动。
4. 验证健康检查，核对项目、历史版本、讨论和权限。重新登录，确认旧分享和 MCP 令牌失效后按需重新签发。
5. 如果演练失败，保持外部访问关闭，停止新实例，切换回原文件和匹配版本的程序。旧数据库仍保留原凭证。先确认权限和恢复点，再开放访问。

## 上线检查

- 以两个独立账号验证未授权访问被拒绝。测试成员降权、移除、分享撤销及 MCP 委托范围。
- 对真实项目大小和团队并发执行压力测试，关注 409 冲突、429 限流、5xx、延迟分位数、内存、磁盘空间和 WAL 增长。
- 设定升级前备份、恢复演练、密码与团队注册码管理、外部 AI 数据处理边界和访问回收流程。现有版本使用平台账号，没有企业单点登录或密码邮件找回。
- 核对 TLS、数据库卷持久性、反向代理日志脱敏和备份异地保管。单机部署有主机故障风险，恢复时间取决于最近一次备份和实际演练结果。
