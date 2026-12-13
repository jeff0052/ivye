# 每天练一练（父母抗阻训练）

给爸爸、妈妈的每日力量训练。每天三个动作，每个动作录一段视频，手机自动数个数、看动作；三个都识别出来就记 **¥50**，月底由子女一次结清。

- 正式网址：`https://wasteful-pheasant-d8dhwp4f036195-1559183155.tcloudbaseapp.com/fitness/`
- 子女查看：`…/parent/?app=fitness`（今天做了哪些、个数、动作提示、回看视频、本月奖励、标记已结清）

## 三个动作

| id | 动作 | 拍摄 | 数个数用的信号 | 动作提示 |
|---|---|---|---|---|
| `sit` | 坐姿起立 | 侧面全身 | 膝盖角度（髋-膝-踝） | 没站直、坐得不够低、站起后前倾、太快 |
| `wall` | 靠墙俯卧撑 | 侧面全身 | 手肘弯曲（肩-肘-腕） | 手臂弯得不够、身体没成一条直线、太快 |
| `heel` | 扶椅提踵 | 侧面全身 | 肩、髋中点升高多少（按躯干长度归一） | 脚跟抬得不够高、太快 |

**算完成**：识别出至少 5 个（`analyze.js` 的 `MIN_REPS`）。动作好坏只做提示，不影响奖励。今天已经完成的动作，再录一次失败也不会被取消。

## 怎么工作

1. `index.html` 里的 `<input type="file" accept="video/*" capture="user">` 打开手机自带的录像（也可以从相册选）。
2. `app.js` 把视频静音、2 倍速播放，每一帧交给 **MediaPipe Pose Landmarker（lite）** 找出 33 个关节点（全部在手机上算，视频不出手机就能出结果）。
3. `analyze.js`（纯函数，可在 Node 里测试）选一个随动作起伏的信号，平滑后用「回差」计数，再按每个的最高/最低点检查动作质量。
4. 播放的同时把画面缩到 480px、画上骨架，用 `MediaRecorder` 录成一段小视频（约 0.1–2 MB）+ 一张缩略图，上传到云存储 bucket `fitness-videos` 的 `<设备ID>/<dad|mom>/<日期>-<动作>-<时间>.mp4`（私有 bucket，家长页用 3 小时有效的签名链接播放）。
5. 结果写进 `progress` 表：行 id `<设备ID>-fitness-dad|mom`，`app: 'fitness'`，`data.days[日期].ex[动作] = { ok, reps, good, tips, at, sec, tries, video, thumb }`。打开应用就登记一次。
6. 家长页把同一个人多台设备的记录按天、按动作合并；结算记录存在家长设备自己的行（`app: 'fitness-pay'`）。

## 第三方文件（`vendor/`，随网站发布，不访问外部 CDN）

- `vision_bundle.js`、`vision_wasm_internal.js/.wasm`：`@mediapipe/tasks-vision` 1.4.0，Apache-2.0（`MEDIAPIPE-LICENSE`）。
  **改动**：去掉了末尾的 sourceMappingURL；关掉了它向 `odml.pa.googleapis.com` 上报使用统计的功能（`flush()` 直接返回）——国内访问不了，也不该外发。
- `pose_landmarker_lite.task`：MediaPipe 官方姿态模型（lite，约 5.8 MB）。

第一次打开录像页会下载约 21 MB（wasm 15 MB + 模型 6 MB），之后由浏览器缓存。

## 测试

- `node` 里 `require('./analyze.js')` 可以直接喂关键点序列测试计数和提示。
- 端到端：用 Playwright 在页面里画一个「假人」做动作并录成 webm，`setInputFiles('#cam', …)` 交给应用，MediaPipe 能识别这个假人，三个动作都数对了（8/8）。注意模型第一次推理要预热好几秒，所以先在暂停的第一帧上跑一次再开始播放，否则开头几个会漏掉。
- 真人视频的准确度需要用爸妈的真实视频再调阈值（都在 `analyze.js` 的 `EX` 里）。
