# Issue #25 · Detached Reaper 跨进程并发与清理安全证据

采集日期：2026-12-09
环境：Windows 11 x64；Node `24.18.0`；Windows PowerShell `5.1.26100.10248`；VS Code Desktop（PR #18 基线环境）。
代码基线：PR #18 最终 head `1d8bfb4925605c0aa50a54b7325e98741b33d2f9` + 本 Issue 后继分支 `fix/reaper-race-safe-issue-25`。
关联：Issue #25；PR #18。

## 1. 修复要点

- **跨进程协调原语**：Windows 命名内核 mutex
  `Local\skill-studio-instance-claim-<instanceId>`。Extension Host 通过
  `resources/claim-instance.ps1` 短生命周期 helper 持有；detached Reaper 用同名 mutex
  直接 `WaitOne`。崩溃时内核自动 abandon/释放，无需清理锁文件。
- **adoption 提交点**：claim 内校验身份与 launch token，持久化 `state=running` 后释放
  claim，才报告 adoption 成功。
- **Reaper 决策点**：获取 claim 后**重新读取**最新记录；非 `dormant` 即退出；最终状态、
  完整身份、停止、退出确认、记录更新全在 claim 内。
- **停止语义**：检查 `taskkill` 退出码但**不**视为服务退出；随后重新探测身份。只有证明
  原服务身份不存在才写 `stopped` tombstone；失败/未确认/UNKNOWN 写 `cleanup-pending`
  并保留 record 与 token。schema v2 完整身份（pid、creation time、exe、command line、
  instance directory）缺失即 fail-closed。
- **记录与探测编码**：Node 以 BOM-less UTF-8 写 registry record；Reaper 显式以 UTF-8 读取；
  同时 Node 侧三个 PowerShell 探测脚本（`probeWindowsProcess` / `probeWindowsListener` /
  `probeProcessAlive`）显式设置 `[Console]::OutputEncoding` 为 UTF-8，避免 Windows
  PowerShell 5.1 用系统 ANSI/OEM 代码页输出导致 CJK 路径/命令行在 `execFile` 边界 mojibake。
  真实 CJK 路径测试同时断言 `inspectAuthority`/command-line 归属与 Reaper 停止。

## 2. 证据文件

| 文件 | 内容 |
|---|---|
| `claim-tests.txt` | 真实跨进程 kernel mutex + helper 失败 fail-closed + 非 Windows lease fallback 测试：5/5 PASS（Windows 上 5 项；Linux 上跑 lease fallback 2 项） |
| `reaper-race-tests.txt` | 生产 Reaper + 生产 claim 的真实进程确定性竞态/失败路径测试：10/10 PASS |
| `instance-lifecycle-tests.txt` | PR #18 原有 Windows 进程树测试：6/6 PASS（保留） |
| `unit-run.txt` / `unit-tool-evidence.txt` | transport 14/14、tool-evidence 10/10 |
| `unit-appearance.txt` | appearance 114/115；唯一失败为本地 CRLF 环境导致的 theme artifact `--check`（见 §6） |
| `adoption-wins.reaper.log` | 场景 1：Reaper 先见 `dormant`，adoption 写 `running` 后 Reaper 在 claim 内重读并退出 |
| `adoption-wins.record.json` | 场景 1 结束记录：`state=running`，服务未被杀 |
| `reaper-wins.reaper.log` | 场景 2：Reaper 持有 claim 期间 adoption 获取失败；`taskkill` 退出码 0 后复探确认并写 tombstone |
| `reaper-wins.record.json` | 场景 2 tombstone：`state=stopped`、`stopVerified=true`、`stopProof` |
| `non-ascii-path.reaper.log` / `.record.json` | 非 ASCII（CJK）实例路径：生产 Reaper 按 UTF-8 读取并成功停止，record 不被 mojibake 化 |
| `vsix-sha256.txt` | 新 VSIX 文件名、大小与 SHA-256 |
| `ci-run-48255533197.log` | GitHub Actions `VS Code Extension` 完整日志（首个 PR head） |

## 2.1 Windows CI 结果（GitHub Actions）

Run `48255533197`（workflow `VS Code Extension`，PR #26 head `2c4919b`）：

| Job | 结果 |
|---|---|
| `windows-process` | PASS：`4/4 claim tests` + `6/6 Windows process-tree tests` + `8/8 reaper race tests` |
| `verify` | PASS：manifest、`14/14` transport、`112/112` appearance（Linux 上 theme `--check` 通过）、`10/10` tool-evidence、Web Extension Host、Desktop Extension Host、VSIX 打包（33 files / 129.82 KB） |

`verify` job 的 Linux 环境同时覆盖了本地因 CRLF 无法通过的 theme artifact `--check`，因此 §6
中该本地 PARTIAL 的权威结论为 CI PASS。

final head 的 CI 结果以 PR #26 的 checks 为准；本文件与测试计数对应 final head 的本地运行
（5/5 claim、10/10 reaper race、6/6 process-tree、14/14 transport、114/115 appearance 本地/
112/112 Linux CI）。

## 3. 场景 1：adoption wins（Reaper 不使用旧快照）

`adoption-wins.reaper.log` 关键行：

```json
{"instanceId":"instance-32764-1","pid":13228,"state":"dormant","event":"precheck"}
{"name":"Local\\skill-studio-instance-claim-instance-32764-1","event":"claim-acquired"}
{"pid":13228,"state":"running","event":"postclaim"}
{"state":"running","reason":"state-changed","event":"postclaim-skip"}
```

- Reaper `precheck` 看到的历史状态确实是 `dormant`；
- 场景脚本用生产 claim 模拟 adoption 的提交点：持有 claim → 把记录写成 `running` 并刷新
  heartbeat → 释放 claim（真实 `view.js` adoption 的顺序由 `appearance.cjs`
  `the Extension Host holds the same claim` 的源码顺序断言覆盖；production adoption 本身
  需要 VS Code Extension Host，未在本进程级测试中执行，标记 PARTIAL）；
- Reaper 拿到 claim 后 `postclaim` 读到 `running` 并退出；
- `adoption-wins.record.json` 仍为 `state=running`，服务 PID 未被 `taskkill`
  （日志中没有 `taskkill` 事件）。

## 4. 场景 2：Reaper wins（adoption 被拒绝，停止被证明）

`reaper-wins.reaper.log` 关键行：

```json
{"name":"Local\\skill-studio-instance-claim-instance-32764-2","event":"claim-acquired"}
{"event":"test-barrier-released"}
{"pid":20580,"state":"dormant","event":"postclaim"}
{"exitCode":0,"pid":20580,"event":"taskkill"}
{"reason":"exit-confirmed","taskkillExit":0,"event":"stopped-proven-gone"}
```

- Reaper 持有 claim 期间，真实 adoption 侧尝试获取 claim 得到
  `{ ok: false, reason: "claim-busy" }`（`reaper-race-tests.txt` 与本次证据运行的实际输出）；
- `taskkill` 返回退出码 0 后，Reaper 继续轮询并复探原 service 身份，确认消失后才写
  `stopped` tombstone；
- `reaper-wins.record.json` 显示 `stopVerified=true`、`stopProof.taskkillExit=0`、
  `stopProof.probe=process-missing-or-recycled`；record 未被删除，launch token 留给下一次
  activation 在 `cleanupStoppedRecord` 中与 record 一起删除。

## 4.1 场景 3：非 ASCII 实例路径（BLOCKER 回归）

`non-ascii-path.reaper.log`：实例目录名为 `非ASCII-实例-目录`。生产 Reaper 在
`precheck` → `claim-acquired` → `postclaim` → `taskkill` → `stopped-proven-gone` 全流程成功，
没有 `identity-unknown`，且 `non-ascii-path.record.json` 中 `instanceDirectory` 仍为原始 CJK
路径、`serviceCommandLine` 也包含该 CJK 目录（Node 侧 `probeWindowsListener` 已显式 UTF-8
输出；测试断言 `commandLineMentionsPath` 与 `inspectAuthority === match`）。这证明 Node 探测
边界与 Reaper 读取都使用 UTF-8，CJK 路径不会被 mojibake 化或写坏身份。

### 证据重放

证据文件由生产 Reaper + 生产 claim 的测试场景生成，可用以下命令复现（需要 Windows）：

```powershell
cd vscode-extension
$env:SKILL_STUDIO_REAPER_EVIDENCE_DIR = "...\docs\evidence\vscode-reaper-race"
node test/windows/reaper-race.cjs
Remove-Item Env:SKILL_STUDIO_REAPER_EVIDENCE_DIR
```

## 5. 失败路径（真实进程 + 生产被测函数）

`reaper-race-tests.txt` 中的真实进程证据：

- `taskkill failure keeps the record, the identity and the launch token`：
  真实服务仍存活；注入 `taskkill` 失败（exit 5）；record 保留为 `cleanup-pending`，
  token 文件内容未变。
- `taskkill success without a confirmed exit keeps the record and the launch token`：
  exit 0 但服务仍存活 → `cleanup-pending`，record/token 保留。
- `a schema-v2 record with missing identity ...`：生产 Reaper 对缺少
  `serviceCommandLine`/`instanceDirectory` 的记录不 kill，写 `cleanup-pending`
  （reason `no-recorded-service-command-line`），token 保留。
- `PID reuse: a foreign process is never touched...`：recycled PID（creation time
  mismatch）的外部 Node 进程存活；Reaper 未执行 `taskkill`，只把原服务记录 tombstone。
- `a reaper whose holder crashed recovers ...`：holder 进程被 `/T /F` 杀死后，Reaper
  恢复 claim 并停止 `dormant` 服务，证明崩溃锁可恢复。
- `a reaper does not stop anything while a live owner holds the claim (claim-timeout)`：
  测试进程持有生产 claim，Reaper 等待 2 s 后退出；服务存活、record 仍 `dormant`、
  无 `taskkill`。
- `a non-ASCII instance path ...`：见 §4.1。
- appearance 单测：`Node-side fencing`（claim 丢失时不得 kill）、`proven-gone process facts`
  （command line mismatch + foreign listener 不得清理 record/token）、`schema-v2 incomplete
  identity` 不得被 listener 静默修复。

## 6. 局限与诚实标记

- **theme artifact check（本地 PARTIAL）**：本机 `core.autocrlf=true`，仓库以 CRLF
  checkout，而 `scripts/build-theme.mjs --check` 生成 LF；同一 checkout 在基线
  `1d8bfb4` 也失败（已在该 commit 的临时 worktree 复现）。Linux CI 的 `npm run check`
  已 PASS（appearance 115/115），是权威结果。
- **production adoption 动态路径（PARTIAL）**：`view.js` 的 claim 内“校验 → 持久化 running
  → 释放 claim”由源码顺序断言覆盖；真正执行 `restoreOwnedHost` 需要 VS Code Extension
  Host，本进程级测试用生产 claim + 记录写入模拟该提交点（场景 1）。
- **CIM 探测失败的真实 Reaper 注入（PARTIAL）**：生产脚本无法在不修改生产代码的前提
  下注入 CIM 失败；该分支由 `appearance.cjs` 的 `PROBE_FAILED`/UNKNOWN 单测和 reaper
  脚本代码路径覆盖，未提供真实进程证据。
- **GUI 验收（未重跑）**：真实 VS Code + DSH Desktop 的 `restartLifecycle` /
  `reloadHost` / `stopRestored` GUI 证据仍引用 PR #18 的 final7 记录；本轮修复由确定性
  进程级测试覆盖，未重新采集 GUI 截图。
- **Windows CI**：首个 PR head（`2c4919b`）Run `48255533197` 的 `windows-process` 与
  `verify` 均 PASS，详见 §2.1 与 `ci-run-48255533197.log`；独立复核 delta head `e062d34`
  的 Run `48262486373` 两 job 亦 PASS。最终 head（新增 Node 探测 UTF-8 修复、CJK 端到端
  断言、10 项 reaper race、5 项 claim、115 项 Linux appearance）的 CI 结果以 PR #26 checks
  为准。

## 7. 最终整合构建（2026-12-09）

Issue #25 的 claim/reaper 实现在 PR #26 tip `d98bdc1` 上收敛；该 tip 额外修正了一个**打包后才暴露**的
缺陷（不属于 Issue #29）：

- `chat/instance-claim.js` 默认从 `__dirname` 解析 `resources/claim-instance.ps1`；Node bundle 运行在
  `<ext>/dist/node`，打包后路径变成 `<ext>/dist/resources/claim-instance.ps1`（VSIX 中不存在），
  helper 从未启动，`acquireWindowsClaim()` 立即返回 `claim-unavailable`，导致 Extension Host 重启后的
  restore/adopt/stop 全部 fail-closed。
- 修复：`chat/view.js::acquireInstanceClaim()` 传 `helperScript: extensionResourcePath("claim-instance.ps1")`，
  并在 `test/unit/appearance.cjs` 增加断言；独立复核对真实打包 bundle 做 A/B
  （修复前 `claim-unavailable`，修复后 `win32-mutex`）。
- 该 tip 的 Windows 真实进程树测试：claim 5/5、instance-lifecycle 6/6、reaper race 10/10；
  CI run [48282258343](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48282258343) 的
  `verify` 与 `windows-process` 均 success。
- 最终 VSIX 与 GUI 结果见 [`docs/evidence/integration/README.md`](../integration/README.md)。
