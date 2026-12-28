<!--
  SPDX-FileCopyrightText: 2026 object not found
  SPDX-License-Identifier: MIT
-->

# 控制台设计

先选电站，再核对时间。值班员在能量流图查看电力方向，用下方曲线回查全天变化。交易员按交割日核对计划和计量。

光伏、负荷、储能和电网共用一个时间游标。告警始终显示实际触发时刻，移动游标不会改变告警时间。

```
导航     站点选择                          身份与刷新
         电站总览                          查看设备
         能量流向与时点选择                同时刻储能状态
         功率曲线与图例                    最新告警
         每项数据的时间、单位和来源随记录保留
```

深海蓝 #122a45 用于全局导航，雾蓝灰 #eff4f9 作为底色。储能青 #00796c、电网蓝 #3167ce、光伏琥珀 #b96809 在图和明细间保持一致。中文使用系统黑体，数字使用等宽数字特性。标题和字段左对齐，度量值与单位靠近。小屏把站点和当前视图放在最上面，可直接切换时刻和查看数值。

## 现场核对

- 查看曲线时先看设备与时间。选中的历史时刻、超过 15 分钟的旧样本、领先本机超过 30 秒的采样分别提示。横轴等距排布，超过一刻钟的空档断线。多台设备的 SOC 不相加。
- 手机端优先展示带功率的最近一台储能设备。需要最新读数时点「刷新」。确认处置后仍有越限时，“未恢复”计数保留。补报只用于回顾。
- 确认申报后，该交割日不能再提交新版。试算展示每个时段的偏差与金额。选择其他设备或导入失败时，需要明确核对来源才能继续。浏览器离线缓存只存巡站静态文件。

交互参考 [Grafana 仪表盘](https://grafana.com/docs/grafana/latest/visualizations/dashboards/use-dashboards/)、[Ant Design 数据展示](https://ant.design/docs/spec/data-display-cn/)、[Element Plus 表格](https://element-plus.org/zh-CN/component/table.html)、[ThingsBoard 仪表盘](https://thingsboard.io/docs/user-guide/dashboards/) 与 [Grafana 面板链接](https://grafana.com/docs/grafana/latest/visualizations/panels-visualizations/configure-data-links/)。图形、布局和业务文案均为本项目编写。
