<!--
  SPDX-FileCopyrightText: 2026 object not found
  SPDX-License-Identifier: MIT
-->

# 容量与恢复演练

## 迁移和过期指纹

先在隔离副本上计时并检查锁等待、额外索引空间和复制延迟。V5 增加根据负载是否为空计算的列和两个索引，不复制负载或回填第二份队列。正式实施前为 DDL 预留窗口和经过验证的备份。回退程序时保留兼容的新增索引和列，按既有 Flyway 回退流程处理迁移记录，勿编辑已应用的 SQL。

查询计划对照同一租户、设备、时间段和上限。用 `EXPLAIN ANALYZE` 分别检查原谓词 `payload IS NOT NULL` 和 `has_payload=1`。在静止的测试副本对比样本及其顺序。覆盖 0、500、180000 条待投，记录 96 点查询 P95 和实际扫描行数。仅对 SELECT 使用此命令。

live 每轮结束后等 5 秒检查超过 366 天的已确认指纹。每次最多删 500 行，批间让出 10 毫秒，每轮最多 10000 行、1 秒内启动各批。数据库锁等待可能让最后一批超过预算。日志 `Telemetry receipt expiry` 含本租户到期数、最老样本年龄、删除数和耗时。计数以 `10001+` 截断。单轮未清空或最老样本超期超过 60 秒时记录 WARN。观察连续多轮剩余量、最老年龄和按实际墙钟计算的删除速率，持续积压时排查锁等待与复制延迟。无授权不得缩短窗口或删除待投记录。

## 采集收据恢复

确认、权限、冲突、交易及采集审计的既有保留策略均不变。以下演练仅对隔离的导出副本操作。它没有线上归档、删除、写回数据库或修改留存期限的权限。示例将租户 1 的一段成功采集审计按主键排序，使用 MySQL 客户端批处理、原始输出、无表头和 UTF-8，每行一个 JSON 数组。

```sql
SELECT JSON_ARRAY(id,tenant_id,station_id,who,action_name,detail,ts)
FROM activity WHERE tenant_id=1 AND action_name='TELEMETRY_INGEST'
AND id BETWEEN 1 AND 100000 ORDER BY id;
```

将完整结果保存为受限目录下的 `sample.jsonl`，记录源端行数、主键范围和摘要。审计资料不得放入仓库、网站或普通日志。以下 Bash 示例从部署仓根目录执行，先设置 `DATA_DIR` 指向该受限目录。目标目录 `segments` 和恢复文件 `restored.jsonl` 都必须尚不存在。

```sh
MANIFEST_DIGEST=$(python tools/receipt_check.py pack "$DATA_DIR/sample.jsonl" "$DATA_DIR/segments" --tenant 1)
python tools/receipt_check.py restore "$DATA_DIR/segments" "$DATA_DIR/restored.jsonl" --sha256 "$MANIFEST_DIGEST"
```

1. **分段。** 第一步返回清单摘要，单独保管 `MANIFEST_DIGEST`。若命令失败，先排查错误，不要继续恢复。
2. **恢复。** 第二步逐段校验 SHA-256、首尾主键、行数、顺序、租户和事件类型。看到 `receipts verified` 后核对行数。
3. **复核。** 在隔离临时表抽查至少 1000 行，逐字段与源端快照比较。清单只能验证导出后的完整性，源端快照是否完整仍需另行核对。

新建同结构的独立测量表，用 `ANALYZE TABLE` 更新统计，记录 `information_schema.tables` 中数据和索引分配字节的增量。用实际每日请求量推算 30 天，并以连续观测复核。批量提交仍须为每次请求保留一条收据。

## Java、MySQL、TDengine 分测

在测试环境安装可选依赖 `psutil`。将 `JVM_PID`、`MYSQL_PID` 和 `TAOS_PID` 分别设为实际工作进程 PID，避开父级启动器。若另有 taosAdapter，可加 `--adapter`。命令只读取进程指标，不连接服务。

```sh
python tools/capacity.py --java "$JVM_PID" --mysql "$MYSQL_PID" --tdengine "$TAOS_PID" --seconds 86400 --interval 5
```

RSS 包含共享页。各进程独立峰值与同一时刻合计峰值应分开解读。CPU 为占主机逻辑处理器总能力的比例。容器环境另采 cgroup 限额、缓存、交换和 OOM 事件。预留 25%–30% 主机内存后，分别调整 Buffer Pool、时序库缓存与 Java 堆。隔离 JVM 可从 `-Xms64m -Xmx256m` 和 `--spring.datasource.hikari.maximum-pool-size=6` 开始比较，注意堆外空间和连接等待。不要把一次短测数值直接写成线上上限。

使用 JDK 17 可先关闭环境变量采集，再在专用测试 JVM 采样。只使用模拟凭据，限制录制文件访问。

```sh
jfr configure --input profile.jfc --output heap.jfc 'jdk.InitialEnvironmentVariable#enabled=false'
jcmd "$JVM_PID" JFR.start name=capacity settings=heap.jfc duration=120s filename=capacity.jfr
jfr print --events jdk.ObjectAllocationSample capacity.jfr
```

以下为待验证目标。分别测试 demo 和 live 冷启动。100 台及 1000 台均需持续 24 小时无 OOM，检查 CPU 是否持续低于 75%，同时复核查询 P95、断连恢复和计量一致性。保留现有组合包和驱动，待长测后再决定是否调整默认连接池及部署预算。
