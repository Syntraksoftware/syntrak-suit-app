# Syntrak View
Syntrak 主控上位机程序

## 技术栈
Python / PyQt6 / Bleak（BLE GATT 客户端）/ PyVista、Qt3D（3D 人偶可视化）

> Python 依赖已**精确锁定**在 `requirements.txt`（全部 `==` 固定到已验证版本，含 PyQt6/PyQt6-3D、bleak、qasync、numpy、pyqtgraph、PyOpenGL、matplotlib、numpy-stl），防止将来升级导致不兼容。新建环境 `pip install -r requirements.txt` 即可复现。

## 目录结构
- `backend/`：只有它和套装通信。`ble/`（BLE、重组器、传感器解析、命令包）、`files/`（下载管理）、`pose/`（无窗口驱动 Leo 的姿态算法，输出真实左右）、`hub.py`（消息逻辑）、`server.py`（本机 WebSocket）。
- `ui/`：PyQt 界面（从 `backend/` 导入）。
- `app/`：新 App「Syntrak Suit」（Tauri 2 + React 19 + three.js，Telos 同款界面），连接 `backend/`。运行：`cd app && npm install && npm run app`。
- `skeleton_qt3d_view.py`、`bvh_player.py`：Leo 的算法文件，原位不动。
- 根目录的 `ble_manager.py`、`sensor_data_parser.py`、`download_manager.py`、`bleNotifyReassembler.py` 只剩一行转发到 `backend/`，旧的 import 照常可用。

## 运行
- PyQt 上位机：`.venv/bin/python main.py`
- 新 App 的后端：`.venv/bin/python -m backend`（`ws://127.0.0.1:8765`）；观察：`.venv/bin/python tools/ws_tail.py --connect`
- 测试：`.venv/bin/python -m pytest -q`；PyQt 回归：`.venv/bin/python tools/ui_smoke.py OUT_DIR`（会弹出窗口）

## 项目功能
- BLE 连接：扫描、连接 ESP32-S3 主控、发现服务与特征
- 文件操作：文件列表查询（JSON）、断点续传、BVH 文件下载/上传
- 数据接收：传感器数据解析、实时 3D 人偶骨骼显示
- 欢迎界面、系统信息展示

## 下载协议要点（与固件配套）
- `chr_real` 通道 UUID `c0b0a090-8070-6050-4030-2011ddddbbaa`
- 5 字节分片头（flags + total_le2 + offset_le2），分片最大 239 字节
- 下载超时 3s；**每收到一个有效数据块重置超时定时器**，只有真正长时间无数据才触发超时重传

## 修改日志
- 2026-11-06 **新 App：Syntrak Suit（`app/`，Tauri + React + three.js，Telos 同款界面）+ Python 后端（`backend/`）**
  - 交接说明：`docs/handoff/2026-11-06-syntrak-suit-app.md`；设计：`docs/superpowers/specs/2026-11-06-syntrak-suit-app-design.md`
  - 后端 `python -m backend`：BLE、协议、SD 卡命令、Leo 的姿态算法（无窗口驱动 `Qt3DSkeletonWidget`，算法文件未改）；`ws://127.0.0.1:8765` 推送 pose(20Hz)/sensors(5Hz)/state/log/files/downloads；只允许本机 App 来源连接
  - 输出坐标约定：+y 上，人物面向 +z，解剖学左侧在 +x；骨骼名按解剖学左右（只做 L/R 改名，不做镜像）
  - 8 个页面：Connect、Live（Telos 滑雪人实时跟随，正/侧/顶/自由/正+侧视角，滑雪人/骨架/两者，膝角·髋高·前倾）、Calibrate（仅指引，校准在手表上做）、Sensors（我们 13 个绑带在滑雪人上的位置与状态）、Graphs（按传感器/分组选，Y/X/Z，10/30/60 s）、SD card、Log、Settings
  - Tauri App 启动时若后端未运行会自动 `exec .venv/bin/python -m backend`，关窗口时停止
  - 切换页面不再重建 3D（已打开的页面保留、隐藏时暂停 3D，隐藏页面不再随数据重绘），加淡入动画
  - SD 卡：文件夹按日期显示、最新在前（时钟未同步的日期标出并排后），文件自然排序，每个文件显示下载状态；下载显示百分比和字节数，可暂停/继续（中断的下载从断点继续）；删除在页面内确认（Tauri 窗口不支持 `window.confirm`）；刷新会重读根目录和所有已展开的文件夹并显示更新时间
  - Connect：必须先选中套装才能连接（之前会直接连第一台）；Log 按来源上色
  - 开发分支：`feat/suit-app`
- 2026-11-06 **后端重构 + macOS 修复**
  - 套装通信代码移入 `backend/`：`ble_manager.py`、`sensor_data_parser.py`、`download_manager.py`、`bleNotifyReassembler.py` 在原位置只剩一行转发，旧 import 照常可用；PyQt 界面移入 `ui/`
  - macOS 文件列表无显示：命令写入改 `response=True`（命令特征只声明 write，CoreBluetooth 会静默丢弃无应答写）
  - 重组器：单片包（角度/设备信息）不再打断正在组的多片包（文件列表偶发丢失）
  - 观察模式：热路径调试 print 与 `angle_log.txt` 默认关闭，"Debug log" 勾选开启；System Log 限 2000 行（原来越跑越卡）
  - 旧固件 166B 角度包不再带 `frame_cnt=0`（=未知，不是 0）；固件日志带 `[FW] ` 前缀
  - 删除无引用代码：`skeleton_2d_view.py`、`skeleton_3d_view.py`、`imu_defs.py`、`test.py`、`test_qt3d*.py`
  - 测试：`.venv/bin/python -m pytest -q`（33）、`cd app && npm test`（48）；PyQt 回归 `tools/ui_smoke.py`
- 2026-10-22 **雪杖3D模型跟随前臂拧动 + 右手镜像对称**
  - 雪杖挂到 Hand 骨骼下，T-Pose 时水平指向后方（绕X轴90°旋转），前臂拧动时雪杖跟着画圈
  - 雪杖偏移：`(0, -0.08, -0.35)`，手柄顶端对准手掌
  - 右手网格绕Y轴180°镜像，与左手拇指方向对称
- 2026-10-05 **下载提速配套：超时定时器按数据块刷新**
  - `download_manager.py`：`on_data_chunk` 每收到一个有效数据块即重置 3s 超时定时器
  - 修复：此前定时器只靠请求重启、不随数据刷新，正常传输中一次短暂停顿即触发误超时，反复发重传请求被正在上传的下位机忽略，导致"upload already in progress"刷屏
  - 配合固件"一次性发完整文件"方案，2.56MB 文件约 49 秒无卡顿下载
- 2026-09-09 传感器查看、主界面 3D 人偶
- 2026-09-01 文件操作，下载列表，断点续传，欢迎界面
