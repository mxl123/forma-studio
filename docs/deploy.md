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
| `FORMA_ORIGIN` | 用户实际访问的完整来源，含协议、域名及非默认端口。不可带路径或末尾斜杠。HTTP 来源支持回环地址和私有网段 IP（如 `http://192.168.50.88:7821`），其他地址必须为 `https://` 并置于反向代理后。 |
| `FORMA_REGISTRATION_CODE` | 团队共享注册码。HTTPS 来源至少 16 字节，建议用密码管理器生成独立随机值并定期轮换。 |
| `FORMA_PORT` | Compose 发布到宿主机的端口，默认 7821。变更后同步修正来源或代理配置。 |
| `FORMA_PUBLISH_HOST` | Compose 发布到宿主机时绑定的地址，默认 `127.0.0.1`。局域网直接 HTTP 访问时设为 `0.0.0.0` 或本机局域网 IP，并将 `FORMA_ORIGIN` 设为 `http://<局域网 IP>:${FORMA_PORT}`。 |
| `FORMA_DB_FILE` | Compose 在数据卷内使用的文件名，默认 `forma.db`。恢复时可切换到新文件。 |
| `FORMA_ADDR` | 直接运行二进制时绑定的监听地址。回环来源默认 `127.0.0.1:7821`，私有网段 HTTP 来源默认监听 `0.0.0.0:<端口>`；容器内固定监听 `0.0.0.0:7821`。 |
| `FORMA_DB` | 直接运行二进制时数据库文件路径，默认 `data/forma.db`。容器内由 Compose 生成。 |
| `FORMA_CONNECTORS_FILE` | 可选。进程可读的项目接口配置 JSON 文件路径，未设置时接口清单为空。 |
| `FORMA_SECRET_*` | 由配置中的 tokenEnv 指定的上游 Bearer 凭据环境变量。每项只注入需要该密钥的服务。 |

## 接入业务接口

先在 Forma 建立独立的联调项目，记录 `GET /api/projects` 返回的项目 ID。管理员决定每个项目能访问的业务服务和接口。该项目的所有编辑者和负责人都可以发送符合清单格式的请求，业务服务应独立核对权限、参数取值和业务状态，并只返回这些成员有权查看的数据。

### 配置文件与密钥

以[研讨室接口清单](examples/rooms-connectors.json)为起点，在版本库之外制作部署副本。替换每一项的 `YOUR_PROJECT_ID`，核对真实目标。文件是一个最多含 512 项的 JSON 数组，空数组表示停用全部接口。未知字段、重复 ID、无效地址或缺少已声明的凭据会使启动失败。

| 字段 | 配置要求 |
| --- | --- |
| `project` | 必填，既有项目 ID。导入副本获得新的项目 ID，需单独授权 |
| `id`、`name` | 项目内唯一接口 ID 和 1–60 字符的显示名。ID 由 1–64 位英文字母、数字、下划线或连字符组成，首位为字母或下划线 |
| `method`、`url` | 只接受 GET、POST 和固定 HTTPS 地址。仅 IP 字面量为回环地址时可用 HTTP。不可含用户信息、查询串或片段，目标必须直接返回结果 |
| `params` | 必填数组。最多 32 个不重复的必填参数名，格式同接口 ID。ID 和参数名均禁用 `__proto__`、`prototype`、`constructor`。无参数时传 `[]` |
| `description` | 可选，最多 400 字符，可说明副作用和返回字段。编辑者及其编辑范围 MCP 客户端可读 |
| `tokenEnv` | 可选。填写以 `FORMA_SECRET_` 开头的环境变量名，沿用接口 ID 的格式和长度上限。值必须非空且不含回车、换行。Forma 使用该值发送 Bearer 凭据 |
| `sendActor` | 可选，默认 false。启用后发送 `X-Forma-Actor` 账号 ID 和 `X-Forma-Project` 项目 ID。上游应先验证服务凭据，再使用这些标识进行授权 |

通过受控环境注入最小权限密钥，配置文件仅存放变量名。不要把值放进原型、地址、描述、镜像、Compose 文件、命令历史或日志。将配置文件的写权限限于运维人员，Forma 仅需读权限。限制服务的出站网络和 DNS 目标。上游需要只读接口时优先使用独立只读凭据，查询参数可能出现在访问日志中，敏感数据应采用受保护的 POST 服务并关闭正文记录。

### 启动方式

**本机二进制**可直接使用[研讨室联调指南](rooms.md)。示例中的 Forma 和预约服务在同一主机网络命名空间内运行，后者只监听 `127.0.0.1:7839`。两进程使用相同的随机 `FORMA_SECRET_ROOMS`，至少 24 个无空白的 ASCII 字符。预约服务通过 `ROOMS_DB` 指定独立数据库，默认 `data/rooms.db`。先启动业务服务，再用已注入密钥、保留原有数据库和来源配置的环境启动 Forma。

```sh
export FORMA_CONNECTORS_FILE=/etc/forma/connectors.json
./bin/forma
```

**Docker Compose** 默认未挂载清单或注入上游凭据。容器中的 `127.0.0.1` 指向容器自身，不能直接访问宿主机的回环服务。容器部署请使用从该容器可达、证书可信的 HTTPS 服务，并将清单 URL 改为对应地址。示例预约服务仅供本机联调，默认 Forma 镜像不包含它。

以下覆盖文件示例可放在宿主机 `/etc/forma/compose.connectors.yaml`。预先创建宿主机清单文件并确保 UID 65532 可读。按实际 tokenEnv 增减变量，优先从部署平台的机密存储注入。此处使用研讨室服务的变量名。

```yaml
services:
  forma:
    environment:
      FORMA_CONNECTORS_FILE: /run/forma/connectors.json
      FORMA_SECRET_ROOMS: ${FORMA_SECRET_ROOMS:?set FORMA_SECRET_ROOMS}
    volumes:
      - type: bind
        source: /etc/forma/connectors.json
        target: /run/forma/connectors.json
        read_only: true
        bind:
          create_host_path: false
```

在原部署目录执行，后续更新、恢复和重新创建容器时保持相同的文件组合及 Compose 项目名。使用 `--quiet` 检查配置，避免将插值后的密钥打印到终端。

```sh
docker compose -f compose.yaml -f /etc/forma/compose.connectors.yaml config --quiet
docker compose -f compose.yaml -f /etc/forma/compose.connectors.yaml up -d --force-recreate --wait forma
```

### 验收与运维

1. 配置和密钥只在进程启动时加载。变更前先暂停联调，保留上一版清单。调整后重启二进制或重新创建容器，再刷新工作台。轮换时协调上游和 Forma 切换，确认新凭据有效后撤销旧凭据。紧急停用可先在上游撤权，再从清单移除相应项目接口并重启。
2. `/healthz` 仅检查 Forma。使用编辑账号核对[接口清单和调用权限](api.md#原型接口联调)，先从浏览器确认一次只读查询。换只读账号和分享链接，确认无法调用。MCP 可在编辑权限下查看清单和检查参数声明，无法执行接口。勿将预检成功视为上游可用。
3. 启动报配置错误时按条目序号核对 JSON、项目与接口 ID、目标和环境变量。清单为空时核对项目 ID、进程实际加载的文件及挂载路径。遇到 502 检查网络、证书、返回码和响应格式。联调全局最多并发 16 次，上游请求总超时 10 秒，响应正文上限 512 KiB。详细限额、错误和重试规则见 [HTTP API](api.md#校验转发与返回)。
4. 在代理和业务服务监控延迟、429、502 与 504。避免记录认证头、请求正文、GET 查询串和完整响应。应用不自动重试业务写入，代理也应关闭对此类请求的自动重试。断连、超时或权限变化后先查业务结果，必要时由上游采用幂等键或业务唯一约束防止重复提交。
5. Forma 在线备份不包含磁盘上的接口清单、密钥或业务数据库。分别保管配置版本、密钥引用和上游备份。恢复后先以未启用接口的配置核对成员权限及项目对应关系，确认无误再接通业务服务。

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
