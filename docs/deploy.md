<!--
  SPDX-FileCopyrightText: 2026 object not found
  SPDX-License-Identifier: MIT
-->

# 在隔离环境运行 MySQL 与 TDengine

本页只用于在一台开发机上验证 `live` 模式。仅体验第十轮审核包请按[本机演示](../README.md#启动演示)启动，无需操作数据库。

1. 准备 PowerShell 7.2+、JDK 17、Maven 3.9、Python 3.10+、Docker Engine 和 Docker Compose v2。
2. 在 `onf-energy-deploy` 根目录打开 PowerShell，依次执行下文命令。同级需有 `onf-energy-server`，第 4 节还需 `onf-energy-edge`。
3. 使用独立空环境，确认 13306、16041 和 8710 端口空闲。这里的 live 服务使用 8710，审核包演示使用 8760。

| 服务 | 镜像 | 仅本机可达 | 持久化目录 |
| --- | --- | --- | --- |
| MySQL | mysql:8.4 | 127.0.0.1:13306 | /var/lib/mysql |
| TDengine 社区版 | tdengine/tsdb:3.4.4.2 | 127.0.0.1:16041 | /var/lib/taos |

Compose 不启动应用，TDengine 节点名与主机名固定为 tdengine。复用数据卷时保持节点名不变。TDengine 社区版 3.4 不提供数据库级授权，执行 GRANT 会报错。独立的非 root 账号用于隔离管理凭证，无法强制限制到单个数据库。请为本应用独占实例及其容器网络。需要数据库级最小权限时，应选择具备强制授权能力的版本并验收拒绝访问的场景。参见官方[权限说明](https://docs.taosdata.com/tdengine-sql/user-and-privilege/grant/)和[用户管理](https://docs.tdengine.com/tdengine-sql/user-and-privilege/user/)。

## 旧版切换

- 第十轮的示例项目名为 `onf-energy-check`，MySQL 和 TDengine 示例库名均为 `onfenergy`。切换项目前先核对实际 Compose 项目、端口及挂载卷。下文命令会使用该项目的命名卷，不会迁移原库。若卷已存在，换用独立的空环境。保留原卷、凭据和可恢复备份，不要让新旧服务同时写入同一套库。
- 已有数据的环境应先停写并备份双库。在隔离副本上核对站点、设备、遥测时间范围、待归档记录和结算数据。确认恢复与回退可行后再切换。下文的初始化和空库验收只用于全新测试环境。
- 同步切换客户端、反向代理和服务端的 `X-ONF-Energy` 请求头，并重新注入 `ONF_*` 环境变量。网关切换前先核对 SQLite 队列。MQTT 发布端、订阅端和 Broker 的权限应同时改用 `onfenergy/stations/…`，同级网关仓库的 `adapters/mqtt/README.md` 说明了旧会话的处理顺序。

## 1. 配置一次性测试环境

下面的命令会在**当前 PowerShell 进程**生成独立的数据库口令和四个 API 令牌。仅对新建临时环境执行一次。持久环境从密钥管理系统注入并保存原凭证。重新生成变量不会更改已初始化卷内的账号。避免将凭证写入仓库、命令历史、样例文件或工单。

```powershell
$names = 'ONF_DB_ROOT_PASSWORD','ONF_DB_PASSWORD','ONF_TD_ROOT_PASSWORD','ONF_TD_PASSWORD',
         'ONF_OPERATOR_TOKEN','ONF_VIEWER_TOKEN','ONF_INGEST_TOKEN','ONF_INSPECTOR_TOKEN'
foreach ($name in $names) {
    $value = 'Onf9_' + [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
    [Environment]::SetEnvironmentVariable($name, $value, 'Process')
}
$env:ONF_DB_USER = 'onf_app'
$env:ONF_DB_URL = 'jdbc:mysql://127.0.0.1:13306/onfenergy?connectionTimeZone=UTC'
$env:ONF_TD_USER = 'onf_app'
$env:ONF_TD_URL = 'http://127.0.0.1:16041'
$env:ONF_TD_DATABASE = 'onfenergy'
$env:ONF_TENANT_ID = '1'
$env:ONF_PORT = '8710'
```

`ONF_OPERATOR_TOKEN` 必填，可选的 `ONF_VIEWER_TOKEN` 和 `ONF_INGEST_TOKEN` 分别用于只读和只上传，`ONF_INSPECTOR_TOKEN` 允许巡检与确认告警，第 4 节验收需要全部四个角色的令牌。令牌须各不相同，长度 32 至 160，仅允许字母数字和 `_.~-`。运营环境分开管理 API 令牌、数据库管理员口令和应用账号口令。

## 2. 初始化数据库

```powershell
docker compose -p onf-energy-check -f deploy/compose.yaml config --quiet
docker compose -p onf-energy-check -f deploy/compose.yaml up -d
docker compose -p onf-energy-check -f deploy/compose.yaml ps
python deploy/tdengine/bootstrap.py --initialize-local
```

确认 `docker compose ... ps` 中 MySQL 为 `healthy`，且 Python 输出 `TDengine database, supertable and non-root login verified.` 后再继续。

首启时 [MySQL 官方镜像](https://hub.docker.com/_/mysql/)创建 onfenergy 数据库与 ONF_DB_USER，授予该库内权限以供 Flyway 建表和迁移。后续可在部署系统区分迁移账号与运行账号。

初始化工具只接受默认回环地址和 onfenergy 库。它通过 taosAdapter 等待管理员连接就绪，依次执行 [init.sql](../deploy/tdengine/init.sql) 的单行 SQL，建立毫秒库和 samples 超级表。接着执行 SHOW USERS，缺少应用用户时以 CREATE USER 创建，最后用 ONF_TD_USER 验证读取。无需执行 GRANT。工具不修改已有用户口令，也不会修正已有库的时间精度。初始化失败时检查 16041 映射、原有卷的管理员口令和应用账号配置。手工建库可用 `docker compose -p onf-energy-check -f deploy/compose.yaml exec tdengine taos -u root -p -f /opt/init.sql` 按提示输入口令，之后仍需创建或验证应用用户。参考 [Docker 部署](https://docs.tdengine.com/operations-and-tooling/operations/deployment/docker/)、[镜像版本](https://hub.docker.com/r/tdengine/tsdb/tags)和[命令行说明](https://docs.tdengine.com/operations-and-tooling/tools/taos-cli/)。

## 3. 启动本地 live 服务

在同一 PowerShell 中构建后，以下命令在后台作业内启动服务，并从子进程环境移除两个管理员口令。示例仅运行 API。Maven 显示 `BUILD SUCCESS` 后再启动作业。

```powershell
mvn -f ../onf-energy-server/pom.xml package
$service = Start-Job -WorkingDirectory (Get-Location).Path -ScriptBlock {
    [Environment]::SetEnvironmentVariable('ONF_DB_ROOT_PASSWORD', $null, 'Process')
    [Environment]::SetEnvironmentVariable('ONF_TD_ROOT_PASSWORD', $null, 'Process')
    java -jar ../onf-energy-server/target/onf-energy-0.1.0-SNAPSHOT.jar --spring.profiles.active=live
}
Receive-Job -Job $service -Keep | Select-Object -Last 8
```

启动需要数秒。重复最后一行，确认应用已启动且激活 live。live 启动会执行 Flyway 迁移。V6 新增手工批次设备明细表，保留历史摘要。服务不自动生成演示站点。可用下面的只读请求检查身份，预期 role 为 operator，demo 为 false。

```powershell
$headers = @{ 'X-ONF-Energy' = '1'; Authorization = "Bearer $env:ONF_OPERATOR_TOKEN" }
Invoke-RestMethod -Uri "http://127.0.0.1:$env:ONF_PORT/api/me" -Headers $headers -NoProxy
```

## 4. 仅在临时空库验收

**下列命令会写入一座模拟站、两台设备、100 条采样、告警和处置记录、一份模拟结算及审计记录。** 仅用于两个空的临时数据库。脚本会检查回环地址、四个角色的权限、租户、当前租户的站点列表和 TDengine 的采样表。操作者仍须确认运行中的服务实际指向这两个隔离库。已有业务数据时请跳过。

请从 `onf-energy-deploy` 目录执行，确保同级的 `onf-energy-edge/tools/simulator.py` 为配套版本。脚本默认检查 MySQL 映射端口 13306，若隔离环境另行映射，可加 `--mysql-port` 指定与 `ONF_DB_URL` 一致的本机端口。服务端口取自 `ONF_PORT`。

~~~powershell
python tools/verify_live.py --isolated-empty-databases
~~~

脚本自动执行下列检查。最终输出 `PASS  100 archived readings verified. Synthetic data retained for inspection.` 才算通过。

1. SIM-01 上报最近两个已完成的 15 分钟时段，按时段起点标时。重发后检查去重数、最新值、TDengine 时间戳和历史 API 返回的原始字段。
2. SIM-02 以执行当日往前两天的 UTC 日期为交割日，建立 96 点计划，以计划功率的 96% 生成模拟实测值。倒序上报整批，再顺序重放并提交同键异值，核对去重与冲突。另在交割日前后各补一条，共 98 条。检查批内高温恢复、迟到高温只作历史回顾、末段高温仍待处置。只读账号确认应被拒，巡检员可确认一次，恢复由下一条正常采样触发。
3. 脚本按设备直接查询 TDengine 的归档时间戳，每台最多轮询约 30 秒。再经 HTTP 读回 SIM-02 的 98 条记录，截取交割日恰好 96 条。先检查只含 95 段的计量表能否被拒绝，再用包含负偏差单价的完整计量逐段复算。计划金额与偏差金额分别四舍五入到分，再逐段累加，与试算、入账、重复入账和查回的同一版本核对。最后直接核对 TDengine 总行数。

数据保留供人工检查。成功后再次运行会因已有站点而停止。中途失败也可能已保留部分记录，请检查[遥测积压](telemetry.md)和服务日志。不要对已有库反复运行初始化或验收命令。

## 5. 停止

```powershell
Stop-Job -Job $service
Remove-Job -Job $service
docker compose -p onf-energy-check -f deploy/compose.yaml down
```

停止后命名卷仍在。后续访问需保留原有凭证。正式接入前还需验证 TLS、数据库备份与恢复、磁盘容量、时钟同步和站点隔离，确保受信入口承担请求大小与频率限制。不要将数据库端口暴露到公网。
