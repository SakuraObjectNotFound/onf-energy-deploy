<!--
  SPDX-FileCopyrightText: 2026 object not found
  SPDX-License-Identifier: MIT
-->

# ONF Energy Deploy · ONF 储能部署与联调

作者 **object not found** · [objectnotfound6@gmail.com](mailto:objectnotfound6@gmail.com) · [MIT](LICENSE)

这个仓库提供本机演示启动器、MySQL 与 TDengine 部署配置，以及跨仓验收工具。只想体验储能监测和交易模拟，直接运行审核包即可，无需安装数据库。

## 五个项目

ONF 取自作者名的首字母。按需将下列独立仓库放在同一父目录。第十轮统一使用 `X-ONF-Energy` 请求头和 `ONF_*` 环境变量。升级前先看[旧版切换说明](docs/deploy.md#旧版切换)，核对原数据卷、网关队列和 MQTT 会话。

| 项目 | 交付 | 运行入口 |
|---|---|---|
| onf-energy-edge | Modbus TCP 只读网关、设备模拟器、SQLite 队列、独立 MQTT 适配器 | Python 3.10+ |
| onf-energy-server | API、告警与审计、时序归档、交易版本与结算 | JDK 17、Maven 3.9 |
| onf-energy-console | 电站回放、设备管理、交易工作台 | Node.js 24、Vue 3 |
| onf-energy-app | 移动巡站、只读结算、PWA 和 Android 宿主 | Node.js 24，APK 构建另用 Android SDK |
| onf-energy-deploy | MySQL、TDengine、初始化和联调工具 | Python 3.10+，双库模式另需 Docker Compose v2 |

<a id="ai-duty"></a>
## 启动 AI 值班与手机巡站

准备 Python 3.10+、Node.js 24、Java 17 和 Maven 3.9。四个仓库放在同一目录，网关可选。

```sh
git clone https://github.com/SakuraObjectNotFound/onf-energy-deploy.git
git clone https://github.com/SakuraObjectNotFound/onf-energy-server.git
git clone https://github.com/SakuraObjectNotFound/onf-energy-console.git
git clone https://github.com/SakuraObjectNotFound/onf-energy-app.git
cd onf-energy-deploy
python tools/demo.py --ai
```

1. 打开[值班控制台](http://127.0.0.1:8711/)，问“PV-01 13:00 的功率”，再说“交给巡站 A 核查”。核对后派发。
2. 打开[手机巡站](http://127.0.0.1:8711/mobile/)或[预览器](http://127.0.0.1:8711/phone.html)，选巡站 A，回传观察。控制台可退回补测或复核，再起草交班。
3. 输入“每天 08:00 和 18:00 只汇总告警”，检查执行日、接收人和范围。试跑仅自己可见。正式计划按站点时区执行，服务需保持运行。
4. 按 Ctrl+C 停止两个进程。已有构建可运行 `python tools/demo.py --reuse --ai`。更换端口用 `--port 8710 --ai-port 8711`。

试问“15:00 到 17:00 的光伏发电量”，或“核查单 #1 的处理经过”。复测后需填写结单依据。连续提醒支持截止日期，多个接收人要逐份核对。条件触发、调休日历和隔周规则暂不支持。

演示仅监听本机，使用合成数据、本地规则和演示身份。不会控制设备或发起真实交易。Java 重启后还原演示数据。协作记录和计划按端口保存在 `duty/output/private/`，勿提交。外部通知默认关闭，浏览器通知依赖页面权限。不要录入真实站点或个人资料。

测试值班服务可运行 `cd duty`，再执行 `node --test test/*.test.mjs`。

## 启动演示

以下三种方式任选一种。演示只监听本机，使用 H2 内存库。重启会还原合成数据，请勿将服务暴露到局域网或公网。

### 方式一 · Windows 审核包

1. 安装 Java 17，解压完整包，在 `review-10` 文件夹打开 PowerShell。
2. 运行 `.\Start-Review.ps1`，等终端显示控制台和巡站地址。
3. 体验结束后在同一目录运行 `.\Stop-Review.ps1`。若改用其他端口，启动和停止脚本都要加相同的 `-Port 8860`。

### 方式二 · 用 Python 启动现成的 JAR

安装 Python 3.10+ 和 Java 17，在 `onf-energy-deploy` 目录运行。若组合包位置不同，请替换为可信 JAR 的实际路径。

~~~sh
python tools/demo.py --jar ../review-10/ONF-Energy-demo.jar --port 8760
~~~

### 方式三 · 从源码构建并启动

将 server、console、app 和 deploy 四个仓库按上表命名并放在同一父目录。准备 Python 3.10+、JDK 17、Maven 3.9、Node.js 24 和 npm。在 `onf-energy-deploy` 中运行以下命令。

~~~sh
python tools/demo.py --port 8760
~~~

脚本按锁文件安装依赖，构建两个前端，运行后端测试并打包组合 JAR。首次构建需能下载依赖。源码未变时可用 `python tools/demo.py --reuse --port 8760` 跳过构建。

两种 Python 启动方式均在终端按 Ctrl+C 停止。端口按 `--port`、`ONF_PORT`、源码默认值 8710 的顺序选取。第十轮审核脚本默认使用 8760。

## 验证两个页面共用同一站点

在启动服务的电脑上打开[控制台](http://127.0.0.1:8760/)和[巡站页](http://127.0.0.1:8760/mobile/)。切换过端口时，以终端打印的地址为准。手机上的 `127.0.0.1` 指向手机自身，可在电脑浏览器中切换手机视图。

1. **检查能量流。** 选第一座演示站，将回放切至 2026-08-21 13:15，核对光伏、用电、储能与电网的箭头和读数。
2. **验证交易。** 在「交易工作台」保存当天的示例计划。刷新巡站页的「交易」，应能看到相同的草稿版本。回到控制台确认计划，导入 ESS-01 的 96 点曲线。点「试算并核对」，未修改的首站示例应为 1,116.64 元。确认模拟入账后可导出结算，并在巡站页刷新查看。
3. **验证告警。** 在巡站页填写并提交电池簇告警的处置记录。刷新控制台的「告警中心」和「操作审计」，核对记录。确认不代表设备已经恢复。

### 可选 · 验证网关重投

在另一个终端进入 `onf-energy-edge`，端口与演示服务保持一致。

~~~sh
python -m tests.check_demo --station 2 --port 8760
~~~

自检先核对 `/api/me` 的演示标志，向第二站 ESS-01 写一条模拟采样。模拟回执丢失并重开 SQLite 后，重发应计为重复，历史回读应与原采样一致。MQTT 适配器另见网关仓库的 `adapters/mqtt/README.md`。

### 启动故障

- 端口已占用时，改用空闲端口并同步修改浏览器地址和自检命令。
- 缺少控制台或巡站页时，改用配套组合包或按方式三重新构建。
- `tools/verify_live.py` 会写入双库。只在[独立空库](docs/deploy.md)执行，切勿接入业务库。

## 文档

- [架构、数据库边界与可替换能力](docs/architecture.md)
- [控制台布局](docs/design.md) · [遥测协议](docs/telemetry.md) · [申报与结算算例](docs/market.md)
- [隔离双库部署与检查](docs/deploy.md) · [容量与恢复演练](docs/capacity.md)
- [发布前隐私检查](docs/release-review.md)

## 版本与发布

五仓采用 0.1 系列，通过 API 通信。数据库账号、前端环境文件、签名材料和硬件映射分别管理。GitHub Actions 仅做校验，不自动发布或连接现场设备。

发布前逐仓检查工作区与暂存区，并人工核对二进制资源、命名、签名和依赖许可。原创代码采用 [MIT](LICENSE)，第三方组件保留各自许可。
