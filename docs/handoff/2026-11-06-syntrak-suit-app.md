# 交接：Syntrak Suit App + Python 后端（2026-11-06）

分支 `feat/suit-app`（从 `feat/algo-test` 开出，都未 push）。写给接手的人（Matthew、Leo）：现在到了哪一步、怎么跑、哪些已经用真套装验证过、哪些还没有、留下了什么问题。

## 一句话

SyntrakView 的套装端被拆成 **Python 后端**（`backend/`，唯一和套装通信的代码，内含 Leo 的姿态算法）和 **新 App**（`app/`，Tauri + React + three.js，和 Telos 同一套界面与滑雪人）。PyQt 上位机（`main.py` + `ui/`）照常可用，行为不变。

## 怎么跑（Mac）

```bash
.venv/bin/python -m backend                 # 后端，ws://127.0.0.1:8765（App 会自动启动它，手动跑也行）
cd app && npm install && npm run app        # App 窗口（第一次编译 Rust 约 1 分钟）
cd app && npm run dev                       # 只开网页版 http://localhost:1421（需要后端另外开）
.venv/bin/python tools/ws_tail.py --connect # 不开 App，直接看后端在推什么
.venv/bin/python main.py                    # 旧 PyQt 上位机
```

测试：`.venv/bin/python -m pytest -q`（后端 33 个）、`cd app && npm test`（前端 48 个）、`.venv/bin/python tools/ui_smoke.py OUT_DIR`（PyQt 回归，会弹窗）。
依赖：Python 包用 `uv pip install --python .venv/bin/python …`（这个 venv 是 uv 建的，没有 pip）。同一时间只能有一个程序连着套装（PyQt 或后端二选一）。

## 结构

```
套装 ──BLE──> backend/ble/manager.py ──> backend/hub.py ──> backend/server.py ──WebSocket──> app/src/link.js ──> 各页面
                   │                        │                                                   └─> app/src/stage/（3D）
                   │                        └─ backend/pose/engine.py（无窗口跑 Leo 的 Qt3DSkeletonWidget._update_poses）
                   └─ backend/files/（SD 卡：列目录、备注、删除、下载；下载在后端进行，切页面不中断）
```

- **姿态**：后端每收到一个角度包（20Hz），喂给 Leo 的 widget 算一次，读出 19 根骨头的局部旋转，发 `pose`。Leo 改算法只需改 `skeleton_qt3d_view.py`，新 App 立刻生效。
- **坐标约定（App 依赖它）**：+y 向上，人物面向 +z，解剖学左侧在 +x；骨骼名按解剖学左右（`UpperArm_L` = 穿戴者的左上臂）。Leo 的 widget 本来几何就是解剖学正确的，只是骨骼按屏幕左右命名，所以后端**只做 L/R 改名，不做镜像**（`backend/pose/engine.py` 有测试锁住）。
- **滑雪人**：App 把我们的骨架做成一个"代理骨架"（`app/src/stage/proxy.js`，23 根骨：Leo 的 19 根 + Telos 骨链需要的 Spine1/Spine3/肩/脚尖，恒为单位旋转），交给 Telos 原样的 `character.js` 重定向到滑雪人上。每帧把最低点（滑雪板底）放回地面，所以蹲下时髋会下降、脚不离地。
- **从 Telos 复制的文件**（第一行注明来源 commit，需手动同步）：`app/src/ui.css`、`app/src/stage/character.js`、`app/src/stage/skisplay.js`、`app/public/skier/*`。

## WebSocket 消息（后端 → App）

| type | 频率 | 内容 |
|---|---|---|
| `state` | 变化时；新连接先收到 | scanning, devices[{address,name}], connected, address, device{hw,fw,name,battery}, recording |
| `pose` | 20Hz | frame（旧固件为 null）, bones{名: [w,x,y,z]}, angles{"1".."13": [y,x,z]（原始，未 wrap）} |
| `sensors` | 5Hz（连接时） | link{angle_hz, imu_hz, frame, frames_per_packet}, sensors{"1".."13": {online, rate, still, status, q}} |
| `log` | 每行 | source(suit/files/firmware/warn/debug), line |
| `files` / `remark` / `downloads` | 回复时 | SD 卡目录、备注、下载进度 |

App → 后端命令：scan、connect{address}、disconnect、record{on}、sync_time、debug_log{on}、list_dir{path}、select{path}、save_remark{path,text}、delete{path,dir}、download{path}、set_download_dir{path}。后端只接受本机 App 来源（无 Origin、`http://localhost:1421`、Tauri）。

## 已用真套装验证

- 后端：扫描、连接、pose 20–21/s、sensors 5/s、state 有固件 `SW_V1.0_202608` 和电量；断开后 `connected:false`、不再发 pose、后端不崩。
- SD 卡（经后端）：根目录 14 个文件夹，`20261106` 下 10 个文件，`1.bvh`（43993 B）1.5 秒下载完成。
- App：连到后端，chip 显示正确；无套装时 Live 的滑雪人站姿、双板平行、脚在地面；Sensors 绑带位置；Calibrate 两个姿势图。
- App 自动启动后端：Matthew 重开 App 后，正在运行的后端的父进程就是 App（`target/debug/app`）。
- PyQt 上位机回归（`tools/ui_smoke.py`）通过。

## 还没验证（下一步要做）

1. **左右方向**：穿戴者举左手 → 滑雪人举左手（Front 视角在屏幕右边）。逻辑和测试都对，但还没真人确认。
2. **蹲和前倾**：Live 的膝角、髋高、前倾数字跟着动；滑雪人蹲下时脚不离地。
3. **SD 卡在 App 里**：浏览、下载时切换页面，下载继续。
4. **关窗口时后端是否停止**（`app/src/backendProcess.js`）：自动启动已确认；关窗口 → `lsof -iTCP:8765` 应为空，还没确认。
5. 前端还没做最后的整体代码审查（后端已审，4 个 Important 已修）。

## 给 Leo / 固件的问题

- **双腿交叉**：一帧实测数据按 Leo widget 的几何算，解剖学右脚在 x=+0.306，和左脚（+0.302）几乎重合，左小腿 S6 = `73/-59/-79`。这是算法输出本身（PyQt 同样数据也会交叉），先在手表上校准再看；校准后仍交叉就是算法问题。
- **CAL_VALID 从不置位**：所有传感器状态都是 0x11/0x13，App 因此不显示任何"已校准"状态。
- **帧号走得慢**：80 个角度包帧号只走 57（每包 0.71 帧），包会重复同一帧或计数不是 60Hz。
- **欧拉角没有 wrap**（例如 505.5°），App 显示时折到 ±180°（Settings 可改回原始）。
- 第 4 个特征 `…2014…`（notify）没有用到；SD 卡有一个 `20410611` 文件夹（时钟未同步时写的日期）。

## SD 卡下载的已知情况

- `20261106/11.bvh` 下载失败：`.downloading` 文件 0 字节，套装一片数据都没发（重试 10 次后放弃）。可能那个文件还在录制，或套装回了错误；在 App 里点 Resume 再试，看 Log 页里套装说了什么。
- App 重开后 Downloads 卡是空的：后端只在下载状态变化时才推 `downloads`，新连接收不到之前的记录。要修：新客户端连上时补发一次 `downloads`（和 `files`）。
- 后端新增了 `pause_download` / `resume_download` 命令，需要重启后端（重开 App）才生效。

## 延后的小问题（不影响 demo）

- PyQt 的 System Log 里固件行多了 `[FW] ` 前缀。
- `record`/`debug_log` 用 `bool()` 转换，字符串 `"false"` 会被当成 true。
- 浮点 NaN 会产生非法 JSON，App 会丢掉那一条消息。
- 切换套装时，旧连接迟到的断开回调可能把新连接标成断开（`BleManager._on_ble_disconnected` 没比对 client）。
- `backend/__main__.py` 的 `wire()` 没有直接测试。
- 通过后端开 debug_log 时 `angle_log.txt` 的帧号是 0。
- "BLE disconnected unexpectedly" 归类为 suit 而不是 warn。
- 新连接理论上可能先收到 pose 再收到 state。
- 对时用 `-time.timezone`，不考虑夏令时。
- Debug log 开关显示的是 App 自己上次的选择（后端不回报状态）。

## 做过的取舍（详见 `.superpowers/sdd/*/progress.md`，本地文件）

- 直接在 `feat/algo-test` 上开发，没开 worktree。
- 代理骨架 23 根骨（Telos 的 `character.update()` 按父骨配对计算，每根 Telos 骨都要有对应）。
- 髋高 = 髋到较低脚踝的高度（站立 75 cm），因为页面看不到 3D 舞台的落地偏移。
- Calibrate 只做指引（校准在手表上），步骤 1 只在 13 个都在发数据时才打勾，其余从不打勾。
- 已打开的页面保留不重建（解决切页卡顿），隐藏时暂停 3D。

## 之后

- 打包（PyInstaller 把后端打成 sidecar、Mac/Windows 安装包）：设计上排在所有页面之后，demo 可以从 repo 直接跑。
- Library 页（播放下载到电脑上的 BVH）。
- Windows 上测试新 App（Leo 的机器）。
- 以后并入 Telos：页面和 Telos 用同一套 `ui.css`/滑雪人，迁移成本低。
