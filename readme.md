# Syntrak View
Syntrak 主控上位机程序

## 技术栈
Python / PyQt6 / Bleak（BLE GATT 客户端）/ PyVista、Qt3D（3D 人偶可视化）

> Python 依赖已**精确锁定**在 `requirements.txt`（全部 `==` 固定到已验证版本，含 PyQt6/PyQt6-3D、bleak、qasync、numpy、pyqtgraph、PyOpenGL、matplotlib、numpy-stl），防止将来升级导致不兼容。新建环境 `pip install -r requirements.txt` 即可复现。

## 目录结构
- `backend/`：只有它和套装通信。`ble/`（BLE、重组器、传感器解析、命令包）、`files/`（下载管理）、`pose/`（无窗口驱动 Leo 的姿态算法，输出真实左右）、`hub.py`（消息逻辑）、`server.py`（本机 WebSocket）。
- `ui/`：PyQt 界面（从 `backend/` 导入）。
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
