# SKILL Studio for VS Code · Extension Host 重启生命周期证据

采集日期：2026-12-09
环境：Windows 11 x64；VS Code Desktop `1.149.0`（commit `fd90a6deb0`）；DSH Desktop `0.2.2-rc.5`；Node `24.18.0` / DSH 内置 Node `24.21.0`；不使用 WSL。
扩展：`odango-chan.skill-studio 0.4.0`。完整 Session/wrapper 生命周期证据来自 `skill-studio-0.4.0-lifecycle-final4.vsix`（独立复核前的候选构建）；两轮复核修复后的最终构建 `skill-studio-0.4.0-lifecycle-final7.vsix` 重新跑了身份恢复、dead-service 恢复、Stop 清理与全部自动化测试（`final7-root-check.json`、`unit-tests.txt`、`windows-process-tests.txt`）。final4 与 final7 共享同一生命周期实现；final7 增加的是复核后修正的 fail-closed 分支（token 传输失败/明确拒绝、dead service、foreign authority、adoption 串行化、hostInfo 失效）。
驱动：[`vscode-extension/test/gui/acceptance.cjs`](../../../vscode-extension/test/gui/acceptance.cjs) 的 `chatOpen` / `agent` / `restartLifecycle` / `reloadHost` / `stopRestored` 步骤；所有命令通过真实 Command Palette 执行。

## 1. 根因（真实进程树）

旧版把 `spawn()` 返回的 `cmd.exe` launcher wrapper 当成实例身份：

```text
Extension Host (node)
└─ cmd.exe /d /s /c "…\dsh.cmd …"      PID 2112   ← 旧记录 record.pid
   ├─ conhost.exe
   └─ DeepSeek Harness.exe             PID 16856  ← 真正监听 127.0.0.1:60419 的服务
```

`baseline-before.json` 保留旧记录与真实 listener 的完整快照：记录 `pid=2112`、`executablePath=C:\WINDOWS\system32\cmd.exe`，但 `Get-NetTCPConnection` 的 `OwningProcess=16856`（`DeepSeek Harness.exe`）。

## 2. 修复前失败复现

1. 启动 baseline 0.4.0，打开 DSH Chat，记录 Session `session-120511e6-b678-4111-9a95-8c8e1bf55d84`。
2. 只结束 wrapper：`taskkill /PID 2112 /F`（不带 `/T`）。
3. `baseline-after-wrapper-kill.json`：wrapper 消失，**16856 仍存活**，DSH 仍可服务。
4. 执行真实 `Developer: Restart Extension Host`。
5. `baseline-after-restart.json`：新实例 `a2ec7c2b6cd2205a4b3bb71c`（wrapper PID 4952）被创建；旧服务 16856 成为 orphan；新会话为 `null`。

这就是“只替换 PID 字段”无法修复的生命周期问题。

## 3. 修复后的真实 GUI 结果

### 3.1 Wrapper 消失 + 两次真实的 Extension Host 重启

`rerun-restartLifecycle.json`（4/4 PASS）：

| 检查 | 结果 |
|---|---|
| 记录身份是 DSH 服务而非 `cmd.exe` wrapper | `instanceId=3ede3aa8adc5efdf42fbedda`，`pid=31500` (`DeepSeek Harness.exe`)，`launcherPid=31364` (`cmd.exe`) |
| 只结束 wrapper 后服务仍存活 | `wrapperKilled=true`，`wrapperGone=true`，`serviceAlive=true` |
| 第一次 `Developer: Restart Extension Host` | 同一 `instanceId`、同一 service PID `31500`、同一 Session `session-703e50ad-97d1-42e3-92e0-a1c341a938c1`，对话 `BLUE_42` 仍在 |
| 第二次 restart | 仍同一实例/PID/Session；只有 1 条 running 记录、1 个 `DeepSeek Harness.exe` |

关键点：服务进程没有重启；Session 与真实对话随实例一起保留。`17-wrapper-gone-two-restarts.png` 是第二次重启后的真实窗口截图。

### 3.2 正常 Host 重启

`rerun-reloadHost.json`（2/2 PASS）：同一 instance，Session `session-703e50ad-97d1-42e3-92e0-a1c341a938c1` 前后一致；`13-after-reload.png`。

### 3.3 主动 Stop 与无 orphan

`rerun-stopRestored.json`（2/2 PASS）：

- 对恢复后的实例执行 `SKILL Studio: Stop DSH`，`stopVerified` 结果 `action=kill`, `status=verified`, `killed=true`, `cleaned=true`，service PID 31500 消失，记录删除；
- 重新打开后创建新实例 `213871386c1ec83f3f09de27`，frame 可用；
- 现场检查：只有 1 个 running 记录、1 个 `DeepSeek Harness.exe`（`process-tree-after-lifecycle.json`）。

### 3.4 真实 Agent 对话

`rerun-agent.json`：`BLUE_42`，`completed=true`；`08-real-agent-reply.png`、`conversation.txt`。

### 3.5 两轮复核修复后的最终构建（final7）

`final7-root-check.json` 是在 `skill-studio-0.4.0-lifecycle-final7.vsix`（含两轮复核的 B1/B2/B3/M1/M3 修复）上重新执行的真实 GUI 检查：

- 记录/真实 listener：`instanceId=4291248108175bf72526c51e`，service PID `31852`（`DeepSeek Harness.exe`），launcher PID `34348`（`cmd.exe`）；
- 只杀 wrapper：`wrapperGone=true`，`serviceAlive=true`；
- 真实 `Developer: Restart Extension Host` 后：同一 `instanceId`、同一 service PID `31852`、`state=running`，`sameInstance=true`；
- 新的 Extension Host 输出目录 `output_logging_20261209T141958`，且该目录的日志同时包含 `dshChat.instance.restored`（reason `verified`）、`dshChat.instance.activation-adopted`、`dshChat.connect.ok`，证明是真实重启后的恢复，而不是记录未变；
- final7 还重新通过了真实 GUI `killRestart`（服务死亡→新实例，`final7-killRestart.json`）与 `stopRestored`（Stop→清理→重开，`final7-stopRestored.json`）。

final7 在隔离 profile 首次启动时，DSH 的“Select Workspace Directory”原生目录选择器返回 HTTP 502，导致无法在该全新 profile 上自动完成 DSH onboarding（与扩展无关）。因此完整 Session/对话连续性的 GUI 证据继续采用 final4 候选构建；final7 的 fail-closed 改动（dead service→gone、foreign authority 清理、adoption 串行化、hostInfo 清理、Stop foreign cleanup）由 107 个 appearance 单测、14 个 transport 单测、6 个 Windows 真实进程树测试以及上述 final7 GUI 检查覆盖。

## 4. 自动化测试

| 命令 | 结果 | 文件 |
|---|---|---|
| `npm run test:windows` | **6/6** 真实 Windows 进程树测试 | `windows-process-tests.txt` |
| `npm run test:unit` | `run.cjs 14/14` + `appearance.cjs 107/107` + `tool-evidence.cjs 10/10` = **3/3 suites** | `unit-tests.txt` |
| `npm run build` / `npm run check` | PASS（theme artifacts up to date；manifest checks passed） | 见 CI / 本轮命令输出 |
| GitHub Actions run `48244336998`（final head `3cc4fbb`） | **verify PASS**（Ubuntu：build+check+unit+web+desktop+VSIX） / **windows-process PASS**（真实 Windows 进程树） | https://github.com/odango-chan/dsh-skill-studio/actions/runs/48244336998 |

Windows 测试不是 mock PID：

- 每个 fixture 都是真实的 `cmd.exe` wrapper → 真实监听 Node 服务；
- `probeWindowsListener` 从 `Get-NetTCPConnection` 找 owner；
- 覆盖：wrapper 消失恢复、PID 复用不采用/不杀、stale service PID 由 token+listener 修复、外部端口拒绝、verified stop 清理。

## 5. 证据文件

| 文件 | 内容 |
|---|---|
| `baseline-before.json` | 0.4.0 baseline：wrapper PID 记录与真实 listener |
| `baseline-after-wrapper-kill.json` | 只杀 wrapper 后服务存活 |
| `baseline-after-restart.json` | baseline 重启后新建实例、旧服务 orphan |
| `rerun-chatOpen.json` | 首次启动/打开 Chat |
| `rerun-agent.json` | 真实对话 |
| `rerun-restartLifecycle.json` | wrapper 消失 + 两次 Host restart，4/4 |
| `rerun-reloadHost.json` | 正常 Host restart，2/2 |
| `rerun-stopRestored.json` | 主动 Stop + 重开（final4），2/2 |
| `final7-killRestart.json` | final7：服务死亡 → 新实例，1/1 |
| `final7-stopRestored.json` | final7：Stop → 清理 → 重开，2/2 |
| `final7-11-restarted.png` | final7 `killRestart` 后的 GUI 截图（Stop 步骤的信证据是 `final7-stopRestored.json` 与日志；截图与重启图相同，已删除重复文件） |
| `SKILL-Studio-final7-killstop.log` | final7 kill/stop 步骤所在的 Extension Host 日志 |
| `final7-root-check.json` | final7：wrapper 消失 + Restart Extension Host，同一实例/PID，restored/adopted 事件 |
| `process-tree-after-lifecycle.json` | 修复后真实 wrapper→service 树、listener owner |
| `instance-record-after-lifecycle.json` | v2 记录：service/launcher/adapterPort/instanceDirectory |
| `SKILL-Studio.log` | 扩展输出完整日志 |
| `extension-events.jsonl` | 关键生命周期事件（restored/activation-adopted/stop/adapter） |
| `02-chat-light.png` | Chat 打开 |
| `08-real-agent-reply.png` | 真实 Agent 回复 |
| `13-after-reload.png` | Host restart 后恢复 |
| `15-stop-and-restart.png` | 主动 Stop 后重开 |
| `17-wrapper-gone-two-restarts.png` | wrapper 消失 + 两次 restart 后 |

## 6. 交付物

- 最终 VSIX：`skill-studio-0.4.0-lifecycle-final7.vsix`（32 files，119.4 KB）
- SHA-256：`8FD410B5694E1D6E323B241A2FDC41BE635C2BBC1729F2434923942CBA98B558`
- 源 Commit：本轮 B3/M1/M3/Stop-foreign 修复提交（`feat/vscode-ui-round`，见 PR #18 head / Actions run）
- 安装：`code --install-extension skill-studio-0.4.0-lifecycle-final7.vsix`
- CI：Actions run `48244336998`（final head `3cc4fbb`；`verify` PASS / `windows-process` PASS）

## 7. 已知边界

- 本实现与验证以 Windows 为产品目标；reaper 与 CIM/TCP 探测是 Windows 专用，其他平台不会误判为可用（启动记录路径不同）。
- 稳定 Session 依赖适配器 origin 稳定（`adapterPort` 记忆 + EADDRINUSE 重试）。如果端口被外部进程长期占用而回退到新端口，DSH 会在新 origin 下看不到旧 `localStorage` 指针；此时旧 Session 仍在磁盘，用户可在 DSH 侧栏选择，但不会自动选中。
- 不修改 DSH 上游，不向 DSH iframe 注入 DOM/CSS，不新增常驻 supervisor。
- 真实 GUI 验收使用隔离 VS Code profile；`stop` 通过 `taskkill /T` 结束测试窗口时，DSH 子进程会被一并结束，因此“窗口关闭后的 reaper 清理”以单元测试与 reaper 脚本复核为主，未额外等待 120 秒做 GUI 计时。

## 8. Issue #25 后继修复证据

上述 PR #18 证据对应必修路径（服务身份、adoption、Session 恢复）保持不变。Issue #25 的
detached Reaper 竞态与停止清理修复，以及新的跨进程 claim 原语、失败路径与真实进程证据见
[`docs/evidence/vscode-reaper-race/`](../vscode-reaper-race/README.md)。本轮没有重新采集
真实 GUI 截图；GUI 生命周期证据仍以本文档 §3 的 final7 记录为准。

## 9. 最终整合构建复核（2026-12-09）

§3 的 final7 记录是 PR #18 阶段的基线（尚未包含 PR #26 的跨进程 claim）。JavaScript 版本收敛前又在
最终构建上重新执行了真实 Windows GUI 回归：

- 构建：`d98bdc1` 源码打包的 `skill-studio-0.4.0.vsix`（133884 bytes，
  SHA-256 `F93F7D874D76D88C395279EB9F5338CB8385AA6403C3607DFBE479D9CEB878F9`）。
- 结果：DSH 启动/连接、真实 Agent 回复、Extension Host reload（同实例、同 Session）、
  Stop + 重开新实例、两窗口实例隔离、浅色/深色主题、Markdown Preview 均通过；
  “关闭一个窗口后的记录清理”与“重启后对话立即重新渲染”如实标记 PARTIAL。
- 原始证据与逐项结果：[`final-integration/README.md`](final-integration/README.md)；
  整合结论：[`docs/evidence/integration/README.md`](../integration/README.md)。
- 该轮还发现并修复了 PR #26 的打包 claim helper 路径缺陷（`d98bdc1`），
  修复前真实打包构建在 Extension Host 重启后无法恢复仍存活的 DSH 服务。
