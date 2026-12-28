<!--
  SPDX-FileCopyrightText: 2026 object not found
  SPDX-License-Identifier: MIT
-->

# 设计约定

下面是 `live` 模式的数据流。浏览器和网关通过 HTTP API 访问站点数据，只有服务端连接 MySQL 与 TDengine。默认 `demo` 模式用 H2 内存库，重启后还原样例。

~~~mermaid
flowchart LR
  M[通用 Modbus 模拟仪表] --> Q[只读网关与 SQLite 队列]
  B[MQTT Broker] --> A[单设备订阅适配器]
  Q --> I[遥测 API]
  A --> I
  I --> R[(MySQL)]
  R --> O[重试投递]
  O --> T[(TDengine)]
  T --> S[历史查询]
  R --> S
  R --> C[申报 计量 告警 审计]
  S --> W[Web 工作台]
  C --> W
  C --> P[移动巡站]
~~~

## 数据归属

| 表 | 责任与约束 |
|---|---|
| station | 租户内站名唯一，保存时区、额定功率和容量 |
| device | 站内设备编码唯一，租户与站点组合外键 |
| incident | 设备、规则和活动标志唯一，确认和恢复分别留时刻。恢复后释放活动标志。迟到越限不占活动标志，单独记录补报前采样截止时间 |
| activity | 有操作身份、站点和时间的审计事件 |
| market_plan | 租户、站点、交割日和版本构成主键，申报和结算保留各自的完整 96 点快照 |
| telemetry_latest | 每台设备最近一条完整报文，时间戳更小的消息不覆盖 |
| telemetry_sample | 幂等指纹、待发报文和退避参数。live 成功写入后清除报文，指纹保留至补录窗口外 |
| TDengine samples | 以毫秒为时间键，按租户、站点、设备建子表。存储功率、SOC、温度、厂区负荷、光伏和电网六个指标 |

1. **接收。** 服务端在同一笔 MySQL 事务中写入指纹、最新值、告警变化和待投递报文。
2. **归档。** 事务提交后再投递至 TDengine。同一设备、同一毫秒的报文重试时必须保持内容不变。
3. **查询。** 历史接口合并未确认报文与时序库记录，按时间去重。归档库不可读时返回 503，不用零填补缺失的记录。

本版本未验证分布式事务、跨节点作业分片或高可用切换。

## 多实例部署

每个实例只服务配置的单个租户。后台投递和已确认指纹清理也按这个租户过滤，不能依赖只在请求期间存在的用户身份。两套业务共享 MySQL 时应分别配置令牌和租户编号。测试两个租户使用不同令牌，并确认一个租户离线时，另一个后台任务不会取走它的记录。

数据库访问权限还需独立隔离。应用查询中的租户条件不能约束持有数据库账号的直接访问者。TDengine 社区版部署需要独立实例与受控网络。有关账号边界见[部署说明](deploy.md)。

## 开发参考

| 公开资料 | 采用的通用思路 |
|---|---|
| [若依](https://doc.ruoyi.vip/ruoyi-vue/) 与 [芋道](https://github.com/YunaiV/ruoyi-vue-pro) | 角色分工、操作审计、分离的管理端和服务端。最小实现用服务端身份约束租户 |
| [ThingsBoard](https://thingsboard.io/docs/user-guide/telemetry/) | 让最新快照和历史曲线分开读取，按设备归属做访问检查 |
| [OpenEMS Edge](https://openems.github.io/openems.io/openems/latest/edge/architecture.html) 与 [OpenRemote Agents](https://docs.openremote.io/docs/user-guide/agents-protocols/overview/) | 协议转换放在边缘端，中心统一时间、功率方向和单位。只读采集与现场控制分开 |
| [ThingsBoard 告警](https://thingsboard.io/docs/user-guide/alarms/) | 确认与恢复分开。业务侧按事件时间保留短暂越限和迟到证据 |
| [EMQX 客户端实践](https://docs.emqx.com/en/cloud/latest/best_practices/client_development.html) | 需要独立处理断线和重投。网关的持久化队列只覆盖 Modbus 采集，MQTT 适配器另行配置 |
| [MySQL 锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html) 与 [TDengine REST](https://docs.tdengine.com/developer-guide/connectors-reference/rest-api/) | 串行化同一设备的写入，外部投递检查数据库返回码与实际写入行数 |
| [MySQL InnoDB](https://dev.mysql.com/doc/refman/8.4/en/innodb-introduction.html) 和 [TDengine](https://docs.tdengine.com/quick-start/data-modeling/) | 关系表处理业务一致性，历史曲线按设备和时间组织 |

没有引入以上平台的源码或专有模块。设备、租户、地点与样例完全虚构。没有原系统协议、客户流程、私有 SDK、生产点表、内部地址、实际账单、远程维护通道或电站控制权限。区域市场的出清、准入、偏差规则及硬件适配应作为单独扩展进行验证。

## 规模与使用边界

当前面向开发验证。生产化之前需要核定单站设备数、采样周期、归档延迟与数据库保留成本。不同采样时间的单点快照不能不经对齐就用于交易。一个服务实例通过环境配置绑定一个租户，角色令牌按角色记账，没有组织级人员体系。现场接入前还需接入身份系统、可信 TLS、接入限流、密钥轮换、审计留存和备份恢复。
