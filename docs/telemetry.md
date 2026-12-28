<!--
  SPDX-FileCopyrightText: 2026 object not found
  SPDX-License-Identifier: MIT
-->

# 设备遥测

网关把公开接口定义的设备快照送到站点。平台只接收、查询和生成事件，没有面向设备的下发接口。接入实际设备前，网关需完成采样时间对齐、单位换算和正负号转换。

## 先试一批

在本机启动[第十轮演示](../README.md#启动演示)，再进入同级 `onf-energy-edge` 目录。模拟器仅需 Python 3.10+。请勿向真实站点发送模拟数据。

1. 运行 `python tools/simulator.py --count 2`。终端应打印两条样例，服务端不写入数据。
2. 确认端口为 8760、目标为第一座演示站，再运行以下命令。若使用源码默认端口，将 URL 中的 8760 改为 8710。

```sh
python tools/simulator.py --url http://127.0.0.1:8760/ --station 1 --device ESS-01 --count 96 --send
```

成功时，新增与重复条数之和应为 96。相同时间、相同内容的重发计入重复数。写入会改变演示站的最新状态，重启内存演示可还原样例。

模拟器按 UTC+8 和 2 MWh 无损电池生成最近 96 个已完成的 15 分钟时段。时间戳为区间起点，功率为区间平均值，SOC 取段末。昨日 23:45 的记录覆盖至今日 00:00。

远程沙箱可指定 `--url https://example.org/`。只接受 HTTPS，凭据从环境变量 `ONF_INGEST_TOKEN` 读取。模拟器禁用 HTTP 重定向和环境代理。

## HTTP 接口

所有请求带 `X-ONF-Energy: 1`。live 写入使用 `Authorization: Bearer <ONF_INGEST_TOKEN>` 或操作员凭证，读取使用查看者或操作员凭证。接入令牌只允许上传。站点编号以实际创建结果为准。租户由服务端认证上下文确定。

### POST /api/stations/{stationId}/telemetry

请求体为 `application/json` 数组，每批 1 到 500 条，可以包含多个设备。下面的时间仅演示格式，实际上传请使用采样的 Unix 毫秒时间。

```json
[
  {"deviceCode":"ESS-01","ts":1798345800000,"powerKw":-60,"soc":69.3,"temperatureC":27.2,"loadKw":516,"pvKw":377,"gridKw":199},
  {"deviceCode":"BMS-01","ts":1798345800000,"soc":69.3,"temperatureC":27.8}
]
```

| 字段 | 约束和含义 |
| --- | --- |
| deviceCode | 必填，精确匹配站内已注册编码，最多 64 字符 |
| ts | 必填整数，服务器当前时间前 365 天至后 5 分钟，含边界 |
| powerKw | 储能有功功率，放电为正，充电为负，绝对值不超过 10,000,000 kW |
| soc | 荷电状态，0 至 100，单位 % |
| temperatureC | 设备温度，−100 至 250 °C |
| loadKw、pvKw | 负荷、光伏功率，各为 0 至 10,000,000 kW |
| gridKw | 并网点净功率，购电为正，上网为负，绝对值不超过 10,000,000 kW |

六项测量至少填一项，取有限 JSON 数值。缺测可省略或填 null，平台不会用零或历史值补齐。最新值是整行快照。一个设备同一毫秒的各项数据应由网关先合成一行。

运营员从控制台录入时，系统为每批生成编号，写入和回执同时提交。断网后用原批号查询 `GET /api/stations/{stationId}/telemetry/receipts/{batchId}`。审计摘要显示设备总数和前 3 个编码。新批次可按编号展开设备清单、各自条数和采样范围。采集器沿用原接口。

成功返回 `{"accepted":2,"duplicates":0}`。按租户、站点、设备和毫秒时间去重，批内和跨请求重复都计入 duplicates。同一 JSON 对象出现重名字段时整批拒收，返回 400。相同采样键出现不同值返回 409，参数错误或设备不属于本站返回 400。越权访问其他租户的站点返回 404。整批在一次关系库事务中提交，失败时整批回滚。网络中断后可原样重发，保留首次采样时间。

### GET /api/stations/{stationId}/telemetry/latest

返回该站已有样本的每台设备最新快照，按编码排序。补传旧点只增加历史，不能覆盖最新状态。核心模块可用 Spring `@EventListener` 同步监听 `LatestChanged`。一次事务中每台设备最多触发一次，内容为该批推进后的最新快照。监听器失败会回滚写入。告警单独订阅 `SamplesAccepted`，按设备和时间逐条检查本次新接纳的样本。若同批先越限后恢复，会保留起止时间。

早于此前最新点的越限仅记录为 `historical=true`，`detectedThroughMs` 标记补报前的最新时刻，`recoveredMs` 为空。补报不改变当前告警，重传不重复触发。

### GET /api/stations/{stationId}/telemetry?deviceCode=ESS-01&limit=96

返回时间升序的 JSON 数组。必填 `deviceCode`。可传 Unix 毫秒 `from` 和 `to`，范围左闭右开，默认 0 到 2100-01-01 UTC。先取窗口内最近的 `limit` 条，再升序排列，默认 96，允许 1 到 2000。向前翻页时将最早一条的 ts 作为下次的 to。接口保留原始时间间隔，不补点、不插值。

## 持久化与补投

- demo 的 JDBC 模式用 H2 保存每个快照和最新值。固定日期演示由内部初始化器生成，重新启动会丢弃本次写入。
- live 先把最新值、负载、指纹和重试时间连同审计一次写入 MySQL。HTTP 接收成功表示关系库已提交。每个后台实例仅处理本租户，单次最多取 500 条发往 TDengine。满批确认后，在 1 秒预算内继续启动下一批。出错或不足一批立即结束本轮，默认等 1 秒再调度。预算不强制中断在途请求。维度为租户、站点、设备，各设备有独立子表。时间戳精度为毫秒。相同时间的原样重放覆盖相同记录。
- 客户端检查 HTTP 状态、返回码和受影响行数。确认后才清空 MySQL 的历史负载，最新快照独立保留。超过 366 天的已确认指纹按本租户分批清理，未确认记录不自动丢弃。时序库初始化使用 `KEEP 3650`。实施前按采样频率测算两库容量。
- 失败后延迟从 1 秒加倍到 300 秒，重启后继续尝试。读取历史先取得关系库中未确认的点，再查时序库并按时间合并。时序库不可用时历史查询返回 503，最新值仍可读。不要在同一数据库上直接切换存储模式。
- 发送和归档确认之间可能发生进程中断或多实例并发。投递语义为至少一次，依靠同一子表、同一时间、同一内容保证重放安全。请限制外部写入，避免其他系统改写同一批子表。

可在 MySQL 查看积压与失败次数，排查认证错误、时间精度、保留期和连接中断。持续积压时先修复数据库，再观察补投，不要手动清空负载。

```sql
SELECT COUNT(*) AS pending, MIN(sample_ms) AS oldest_ms, MAX(attempts) AS most_retries
FROM telemetry_sample WHERE next_attempt_ms IS NOT NULL;
```

部署命令见[双库部署](deploy.md)。迁移、超期观察与收据恢复演练见[容量验证](capacity.md)。协议依据包括 TDengine 的 [REST API](https://docs.tdengine.com/developer-guide/connectors-reference/rest-api/)、[数据模型](https://docs.tdengine.com/quick-start/data-modeling/)和[写入语义](https://docs.tdengine.com/tdengine-sql/data-write/insert/)。
