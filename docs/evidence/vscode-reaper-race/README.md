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

## 2. 证据文件

| 文件 | 内容 |
|---|---|
| `claim-tests.txt` | 真实跨进程 kernel mutex 测试：4/4 PASS |
| `reaper-race-tests.txt` | 生产 Reaper + 生产 claim 的真实进程确定性竞态/失败路径测试：8/8 PASS |
| `instance-lifecycle-tests.txt` | PR #18 原有 Windows 进程树测试：6/6 PASS（保留） |
| `unit-run.txt` / `unit-tool-evidence.txt` | transport 14/14、tool-evidence 10/10 |
| `unit-appearance.txt` | appearance 111/112；唯一失败为本地 CRLF 环境导致的 theme artifact `--check`（见 §6） |
| `adoption-wins.reaper.log` | 场景 1：Reaper 先见 `dormant`，adoption 写 `running` 后 Reaper 在 claim 内重读并退出 |
| `adoption-wins.record.json` | 场景 1 结束记录：`state=running`，服务未被杀 |
| `reaper-wins.reaper.log` | 场景 2：Reaper 持有 claim 期间 adoption 获取失败；`taskkill` 退出码 0 后复探确认并写 tombstone |
| `reaper-wins.record.json` | 场景 2 tombstone：`state=stopped`、`stopVerified=true`、`stopProof` |
| `vsix-sha256.txt` | 新 VSIX 文件名、大小与 SHA-256 |

## 3. 场景 1：adoption wins（Reaper 不使用旧快照）

`adoption-wins.reaper.log` 关键行：

```json
{"pid":3796,"state":"dormant","event":"precheck"}
{"name":"Local\\skill-studio-instance-claim-evidence-1","event":"claim-acquired"}
{"pid":3796,"state":"running","event":"postclaim"}
{"state":"running","reason":"state-changed","event":"postclaim-skip"}
```

- Reaper `precheck` 看到的历史状态确实是 `dormant`；
- adoption 在持有同一 claim 期间把记录写成 `running` 并释放；
- Reaper 拿到 claim 后 `postclaim` 读到 `running` 并退出；
- `adoption-wins.record.json` 仍为 `state=running`，服务 PID 3796 未被 `taskkill`
  （日志中没有 `taskkill` 事件）。

## 4. 场景 2：Reaper wins（adoption 被拒绝，停止被证明）

`reaper-wins.reaper.log` 关键行：

```json
{"name":"Local\\skill-studio-instance-claim-evidence-2","event":"claim-acquired"}
{"event":"test-barrier-released"}
{"pid":16616,"state":"dormant","event":"postclaim"}
{"exitCode":0,"pid":16616,"event":"taskkill"}
{"reason":"exit-confirmed","taskkillExit":0,"event":"stopped-proven-gone"}
```

- Reaper 持有 claim 期间，真实 adoption 侧尝试获取 claim 得到
  `{ ok: false, reason: "claim-busy" }`（由 `reaper-race` 测试与证据生成脚本实际输出）；
- `taskkill` 返回退出码 0 后，Reaper 继续轮询并复探原 service 身份，确认消失后才写
  `stopped` tombstone；
- `reaper-wins.record.json` 显示 `stopVerified=true`、`stopProof.taskkillExit=0`、
  `stopProof.probe=process-missing-or-recycled`；record 未被删除，launch token 留给下一次
  activation 在 `cleanupStoppedRecord` 中与 record 一起删除。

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

## 6. 局限与诚实标记

- **theme artifact check（本地 PARTIAL）**：本机 `core.autocrlf=true`，仓库以 CRLF
  checkout，而 `scripts/build-theme.mjs --check` 生成 LF；同一 checkout 在基线
  `1d8bfb4` 也失败（已在该 commit 的临时 worktree 复现）。Linux CI 的 `npm run check`
  是权威结果，见 PR CI。
- **CIM 探测失败的真实 Reaper 注入（PARTIAL）**：生产脚本无法在不修改生产代码的前提
  下注入 CIM 失败；该分支由 `appearance.cjs` 的 `PROBE_FAILED`/UNKNOWN 单测和 reaper
  脚本代码路径覆盖，未提供真实进程证据。
- **GUI 验收（未重跑）**：真实 VS Code + DSH Desktop 的 `restartLifecycle` /
  `reloadHost` / `stopRestored` GUI 证据仍引用 PR #18 的 final7 记录；本轮修复由确定性
  进程级测试覆盖，未重新采集 GUI 截图。
- **Windows CI（待回填）**：见 PR 的 `VS Code Extension` workflow 结果。
