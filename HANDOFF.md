# 交接书：桌宠全链闭环夜——CUA 审批链 + 触摸事件化 + 一键启动 + 三案全破

更新：2026-11-22 23:00 · 分支：main · 最新提交：e6c01a4（桌宠一键启动）+ d6511de（台账三条）· KNOWN-ISSUES 另有两笔未提交

## 当前目标

11-22 白天接主人问「Coopanion 把桌面挪动做成事件怎么实现的」→ 深挖 Coopanion 源码得出事件架构全貌（见记忆 `coopanion-event-architecture-20261122`）→ 主人拍板 1+2：①完成交接书挂着的 pet_cua 挂载+全链测；②照 Coopanion `[touch]` 做触摸事件化。当晚全部落地，CUA 全链闭环（主人亲点「可以」实锤）。

## 已完成

- **Coopanion 事件架构深挖**：出厂散装 TS 源码可读；事件库=JSONL 按 run 分片+cursor 单调+range/around/grep；世界层万物事件化（[voice][typed][answer][touch] 2.5s 合并带次数 + [figure] 换装推词表变化 + [HH:MM] 时间前缀）；CUA 四档审批（截屏=see 不拦）。对照结论：RanaPet 缺「进来的事件化」。
- **pet_cua 挂载（推翻旧认知）**：mcp-servers/ 目录**没有**自动发现，必须显式注册进 openclaw.json `mcp.servers`（fate/moegirl 等全是显式注册；改前备份 openclaw.json.bak-petcua-20261122）；**热重载约 1~2 分钟才生效**（编辑→applied 实测间隔，急验必误判）。注册后截屏+视觉转述实测通（latest.png 落地）。
- **CUA 全链闭环**：网关→MCP 壳→宠物审批弹窗→主人点「可以」→move 执行（run.log「审批结果:通过+动作执行完:move」铁证）。交接书头两条「下一步」就此收官。
- **弹窗看不见案**：根因=**打盹恢复盖审批**（触摸叫醒时 onDoze(false) 把备份旧话恢复进气泡，抹掉「喵？」）。修=审批与打盹互斥三处（renderer.js askActive）；顺带审批文案人话化 describeCuaAction（原 detail 是原始 JSON）。主人实测弹窗可见+可点。
- **触摸事件化（照 Coopanion）**：戳=单击/摸=按住≥800ms/拎=窗口位移≥50px；2.6s 合并窗+45min 冷却（攒单不丢，tick 补投）；走冒一句同款无痕通道（sourceTool=rana_pet_touch）；深睡被碰带「睡梦中被弄醒」标记。**拎起全链实测通**（投递+她回嘴「*任由你摆弄*……随便你放」）。子代理两自主决策：溜达不算拎（wanderTimer 守卫）、被拎算互动叫醒——均合理已留。
- **poke/摸修复（方案 A）**：身体撤 OS 拖拽区改 **JS 手动拖拽**（renderer pointer capture + winDragStart/Move/End 三通道 + 主进程 setPosition），顶条 app-region 保留双保险；拎起检测天然接管（setPosition 连发 move 事件）。代码已落地（子代理施工，语法/grep 全过），宠物已带新代码在岗（pid 61424），**主人三感实测未做**。
- **一键启动宠物**：🐾页签降级页带绿色按钮+__start/__status 端点（spawn 写法照 SnowLuma 先例，防重复启动）。tsc+506 用例全绿，已提交 e6c01a4。
- **台账**：KNOWN-ISSUES 新五条（memory index 孤儿/pet_cua 注册制/审批口径/打盹盖审批/vite 卡池）。
- **start-pet.cmd**：中文注释改 ASCII（cmd GBK 炸行解析的乱码命令报错根治）+ **加 `>> run.log 2>&1`**（日志通道恢复——此前 agent 拉起的实例不写日志，验尸全瞎）。
- **孤儿清理**：22 个 memory index 残留 node 全杀（上游病：每小时整点 5 分成对出生不退场）。

## 进行中

- **手动拖拽（方案 A）代码落地待实测**：戳/摸/拎三感需主人上手验证（pet pid 61424 已带全部新代码）。
- **宠物死亡悬案未结**：今晚 4 起「无声死亡」（全是 agent 拉起的实例几分钟内死，主人双击那次活 3 小时）；旧假说（断线重试耗尽）已作废；验尸通道已开（run.log），哨兵在岗，等下一次死亡定罪。

## 下一步

1. **主人实测三感**：戳（点一下）→ 摸（按住 1 秒）→ 拎（拖走 50px+），完事看 run.log 的 `触摸:` 行与投递。若戳/摸仍零日志=手动拖拽改造有漏，查 renderer pointer capture。
2. **死亡验尸**：哨兵抓到死亡时刻后第一时间翻 run.log（现在有日志了）。
3. **git**：KNOWN-ISSUES 两笔新条目未提交；交接书+归档待提交。推送走主人手动流程。
4. （未拍板）要乐奈 Live2D 模型路线（主人 11-22 方向拍板，具体未展开）；表情差分生图三选项挂起。

## 关键决策

- **审批与打盹互斥**：审批挂着时不许盖 Zzz/恢复旧话——弹窗可用性的根本。
- **触摸**照 Coopanion 口径：合并+冷却控频控钱（主人拍板 45min）；反射表情**不做**（主人拍板：形象/表情走游戏 Live2D 模型路线）。
- **启动按钮**=隐藏 spawn（cmd.exe /c + detached + windowsHide），照 SnowLuma 先例；已在跑探测防重复。
- **pet_cua 审批口径**（修正后）：MCP 侧 15s 先返回，宠物侧审批窗 120s 有效，超时作废。

## 坑与注意

- **改 openclaw.json 热重载 1~2 分钟才生效**——急验必误判（今晚实测）。
- **老 vite 进程对反复死活的端口会卡池**（fetch 每请求挂 10s 超时）：桌宠页假死/按钮失灵先重启 vite 再深挖。
- **agent 拉起的宠物实例曾几分钟内静默死**（4 起）——用 start-pet.cmd（带日志）拉起，别用无日志的直拉。
- cmd 批处理**禁中文注释**（GBK 炸行解析，start-pet.cmd 曾因此跑出乱码命令）。
- 沙盒 bash curl 够不着 [::1]:5173（vite 只听 IPv6 回环）——测 vite 端点走浏览器。
- 长上下文坏字病贯穿（Edit/Write 参数掺错字且报成功）：长代码/长中文一律子代理+短锚点+grep 验收。
- 宠物重启：`taskkill /F /IM electron.exe`（全机仅 RanaPet 用）→ `start-pet.cmd`。

## 相关工件

- 记忆：`coopanion-event-architecture-20261122` / `rana-pet-full-chain-20261121`（11-22 深夜收官节）/ `rana-pet-image-diff-20261122`（Live2D 方向修正）
- 台账：KNOWN-ISSUES 11-22 五条
- 桌宠本体：K:\RanaPet（不入 git；改动文件均有 .bak-touch-20261122 备份）
- MCP 壳：`K:\OpenClaw\.openclaw\.openclaw\mcp-servers\pet_cua.mjs`（.bak-msg-20261122 备份）
- 旧交接书：`docs/handoffs/2026-11-22-桌宠线复刻收官与全链闭环.md`

## 建议

- 建议技能：无强制；实测三感时备 computer-use（截图验收）可加速。
- 验证命令：`cd rana-web && npm test`（506 绿）；宠物在岗 `curl 127.0.0.1:47690/health`；触摸日志 `grep 触摸 K:\RanaPet\run.log`。
