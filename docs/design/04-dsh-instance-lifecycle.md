# DSH 实例生命周期与 Extension Host 重启恢复

状态：IMPLEMENTED（Issue #25 后继修复已实现，待独立复核与 Windows CI 复核）
范围：`vscode-extension` 的本地 DSH 实例登记、恢复、停止、清理；不修改 DSH 上游。
关联：PR #18（基线 `1d8bfb4`）；PR #21 合并提交 `c14634d`；Issue #15；Issue #25（detached Reaper 并发与清理安全）。

## 1. 问题与根因

### 1.1 真实进程树

Windows 上扩展通过 `dsh.cmd` 启动 DSH。`spawn` 返回的 `ChildProcess` 是 `cmd.exe`，不是真正提供 HTTP 服务的进程：

```
Extension Host (node)
└─ cmd.exe /d /s /c "…\dsh.cmd …"        ← spawn() 返回的 PID
   ├─ conhost.exe
   └─ DeepSeek Harness.exe               ← 真正监听 127.0.0.1:<port> 的 DSH 服务
      (ELECTRON_RUN_AS_NODE=1, cli.js)
```

`dsh.cmd` 本身只是设置环境变量并调用 `DeepSeek Harness.exe`。因此：

- 旧版 `record.pid` = `cmd.exe` PID；
- `record.processCreationTime` / `executablePath` 也是 `cmd.exe` 的；
- 端口、launch token、DSH Session 属于 `DeepSeek Harness.exe`。

### 1.2 重启时的错误判定

Extension Host 重启/退出时，`cmd.exe` wrapper 可能先消失，而 `DeepSeek Harness.exe` 仍在服务。新 Extension Host 用旧记录验证时：

1. `probeWindowsProcess(record.pid)` → `MISSING`；
2. 判为 `process-gone`；
3. 删除记录与 launch token；
4. 启动一个新实例（新端口、新 DSH_HOME、新 Session）；
5. 旧服务成为 orphan，继续占用端口和会话。

本仓库在真实 Windows 上复现了该状态：

- 旧记录：`instanceId=a5470d7ea22d852c229fc5b5`, `pid=2112` (`cmd.exe`)；
- 实际监听：`ProcessId=16856` (`DeepSeek Harness.exe`)；
- 只结束 2112 后：16856 仍存活且继续服务；
- 执行真实 `Developer: Restart Extension Host` 后：新实例 `a2ec7c2b6cd2205a4b3bb71c` 被创建，旧 16856 成为 orphan，新会话为 `null`。

因此修复不能只替换 PID 字段，必须把“服务身份”和“launcher 清理身份”分离。

## 2. 设计决策

### D1：服务身份 = 监听 socket 的 owner

启动并解析到 `dsh web:` URL 后，用 `Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort <port>` 找到 `OwningProcess`，再用 CIM 读取其 creation time、executable path、command line。

- `record.pid` / `processCreationTime` / `executablePath` = **服务进程**；
- `record.service` = 同一身份的完整对象（含 `commandLine`, `port`, `authority`）；
- `record.launcherPid` / `launcherCreationTime` / `launcherExecutablePath` = `cmd.exe` wrapper，仅用于诊断/清理，不再用于存活判定。

DSH 的每个实例 command line 都包含唯一实例目录（`--patch <instanceDir>/…`），因此服务 command line 同时是实例归属证据。

### D2：恢复先验证服务，token 是服务证明

launch token 由本扩展生成、只存在 VS Code SecretStorage、绑定一个 authority。只要它仍能在记录的 authority 换取 cookie，就存在一个属于本扩展的活服务，即使记录的 PID 已失效。

恢复状态机：

| 记录进程探测 | token 兑换 | authority listener | 结果 |
|---|---|---|---|
| VERIFIED | 成功 | 属于本实例 | `alive`，采用（必要时升级记录） |
| GONE / MISMATCH | 成功 | 属于本实例 | `alive`，用 listener 修复 PID（`service-reidentified`） |
| GONE | 拒绝 | 无 | `gone`，清理记录后可新建 |
| VERIFIED | 拒绝 | 本实例 listener | `unverified`，**拒绝新建、不杀**；只有用户显式 `Stop DSH` 才停止 |
| 任意 | 拒绝 | 外部进程 | `unverified`，**拒绝新建**，不杀外部进程 |
| UNKNOWN / 探测失败 | 任意 | 任意 | `unverified`，**拒绝新建** |

“拒绝新建”是防止重复实例的关键：旧实例可能仍活着，只是暂时无法证明；此时静默启动第二个实例就是原来的 bug。

### D3：先恢复，后清理

旧顺序是 `reapStaleInstances()` → `restoreOwnedHost()`。慢重启超过 90 秒时，janitor 会在恢复前把 heartbeat 过期的自家记录杀掉。新顺序：

1. 先 `restoreOwnedHost()`；
2. 只有确认没有可恢复实例（`gone` / 无记录）才 `reapStaleInstances()`；
3. 最后才允许 `startOwnHost()`。

扩展激活时额外执行 `adoptOnActivation()`：即使 Chat 视图没有恢复（Secondary Side Bar 隐藏），也先验证并接管活实例、刷新 heartbeat、取消 reaper 的 `dormant` 状态；不启动新实例。

### D4：停止始终身份验证，绝不按进程名批量结束

`stopVerified` 只允许：

- 已验证的 `record.pid`（服务或 legacy wrapper）；
- 或 authority listener 的 command line 嵌入本实例目录时，把该 listener 作为本次停止目标；
- 外部 listener / 探测失败 → `blocked`，不杀、不删记录。

`taskkill /T /F` 只作用于单个已验证 PID；`killProcessTree` 仍是唯一调用点。reaper 脚本同样要求 creation time、executable path、instance directory command line 三者匹配。

### D5：wrapper 消失不等于实例退出

`watchChildExit` 在 `cmd.exe` 退出后先探测监听 socket：

- 服务仍在 → 记录 `wrapper-exited-service-alive`，保持连接与 Session；
- 服务已不存在/被外部占用 → 才标记 exited；
- 探测失败 → 保持现状，不误报退出。

`stopOwnHost` 也不再把“wrapper 已退出”当作“已停止”；它始终通过记录重新验证并停止真实服务。

### D6：适配器 origin 稳定，Session 才能真正续用

服务实例活着、Session 文件在磁盘上，并不等于 DSH UI 会重新选中它：DSH 把当前 Session 放在 `localStorage`（`dsh.sessions.current`），而 localStorage 按 origin 隔离。旧代码每次连接都让适配器监听随机端口，Extension Host 重启后 origin 变化，DSH UI 就认为没有当前 Session 并新建一个。

因此：

- 第一次连接成功后把 `adapterPort` 写进实例记录；
- 后续恢复/重连以该端口为首选（`skillStudio.dshChat.adapterPort` 显式非 0 时仍优先）；
- 上一个 host 的监听 socket 可能尚未释放，`EADDRINUSE` 时在 15 s 内重试同一端口，超时才回退到随机端口；
- 端口真正变化时记录会更新，下一次重启以新端口为准。

这保证“同一实例 + 同一 Session”在真实 Extension Host 重启后仍成立，而不是只保证 PID 相同。注意：`adapterPort` 设置为 `0` 的语义是“使用该实例记住的端口”，不是“每次随机”。

### D7：记录 schema v2 与 v1 迁移

v2 记录增加 `service`、`launcherPid`、`serviceCommandLine`、`instanceDirectory`。v1 记录没有 `service`，恢复时：

- 旧的 wrapper PID 仍可用于停止；
- 如果 wrapper 已消失但 token 在 authority 仍可兑换，则通过 listener 重新识别并升级为 v2；
- 不迁移、无法证明的记录按 `unverified` 处理，不新建第二个实例。

### D8：adoption 与 detached Reaper 共用跨进程 claim（Issue #25 MAJOR-01）

adoption 与 detached Reaper 之间原来只有 heartbeat + 一次性记录快照，存在 TOCTOU：
Reaper 读到 `dormant` 后暂停，新 Extension Host 完成 adoption 写成 `running`，Reaper
继续按旧快照 `taskkill`，刚恢复的 DSH 服务被杀。修复采用 **Windows 命名内核互斥量**：

```
Local\skill-studio-instance-claim-<instanceId>
```

两者共享同一 claim：

- Extension Host（Node）不能直接创建 Windows 命名 mutex，因此通过
  `resources/claim-instance.ps1` 短生命周期 helper 持有：helper 作为当前 Extension Host
  的子进程创建 mutex、`WaitOne`、写出 `ACQUIRED`（或 `ACQUIRED-ABANDONED`）/`TIMEOUT`，
  在 release 标记出现或父进程消失后 `ReleaseMutex` 并退出。helper 不是常驻 supervisor，
  只在一次临界区内存在；
- detached Reaper（PowerShell）用同名 mutex 直接 `WaitOne`；等待上限
  `REAPER_CLAIM_WAIT_SECONDS`（30 s）。拿不到即退出，不杀任何进程；
- 进程崩溃时 Windows 把 mutex 标记为 *abandoned*，下一个 waiter 得到
  `AbandonedMutexException` 并视为成功获取；helper/Reaper 被强制结束时 mutex 由内核释放。
  没有需要清理的锁文件，也没有"锁状态 UNKNOWN 却继续杀进程"的路径；
- 同一进程内嵌套获取（adoption → stop）由 `chat/instance-claim.js` 引用计数复用同一
  helper，外层 release 才释放内核 mutex；Reaper 是独立进程，只会等待；
- helper 的 stdout 只接受精确的 `ACQUIRED` / `ACQUIRED-ABANDONED`；`ERROR`/未知输出一律
  视为 `claim-unavailable`（fail-closed），不得把"helper 失败"当成已获得协调权；
- **fencing**：adoption 持久化 `running` 后、Reaper 在 kill 前、Node Stop 在 kill 前都重新
  检查 claim 仍归自己所有；claim 丢失（helper/Reaper 崩溃）时不得执行破坏性步骤；
- **记录编码**：Node 以 BOM-less UTF-8 写 registry record；Reaper 必须显式
  `[System.Text.Encoding]::UTF8` 读取，不能使用 Windows PowerShell 5.1 的 ANSI 默认编码，
  否则非 ASCII 实例路径会被 mojibake 化、无法匹配身份，并把损坏身份写回记录；
- **dispose 顺序**：先对已持有实例执行 dormant + spawn Reaper（快路径），再用有界等待
  处理 in-flight adoption/connect，最后再处理可能新提交的记录，避免 extension host 被
  提前拆除时留下 `running` 且没有 Reaper；
- 非 Windows（不存在 detached Reaper）保留一个有界 lease 文件作为 fallback，并在文档中
  明确其非主机制、无进程身份证明的局限（claim 测试在 Linux 上仅覆盖该 fallback）。

关键顺序（不可交换）：

1. adoption：**获取 claim** → 重新读取记录 → 校验身份/token → 持久化 `state=running` →
   断言 claim 仍持有 → 释放 claim → 才报告 adoption 成功；
2. Reaper：grace sleep → precheck（仅用于提前退出）→ **获取 claim** → **重新读取记录**
   → 最终状态（必须仍是 `dormant`）、身份、heartbeat 复核 → 停止 → 退出确认 →
   记录更新 → 释放 claim。Reaper 不使用 claim 之前或等待之前的快照做决定；
3. janitor/Stop：获取 claim → 重新读取记录 → 对 janitor 重新执行 `janitorDecision`，
   状态已变（例如 adoption 写入 `running`）即取消；Stop 在 claim 内完成身份复核、
   `taskkill`、退出确认与记录清理。

### D9：停止结果必须被确认，UNKNOWN 绝不当成 GONE（Issue #25 MAJOR-02）

- `taskkill` 退出码被检查并记录（`killExitCode`），但退出码 0 **不**视为服务已退出；
  之后必须重新探测原服务身份（PID + creation time；creation time 不一致说明原进程已
  不存在、PID 被复用）。
- 只有证明原服务身份已不存在，才删除 instance record 和 launch token；`taskkill` 失败、
  服务仍存活、CIM 探测失败或结果不确定时，持久化 `state=cleanup-pending`
  （保留 identity 与 token），下一次 activation 可重试或通过 token adoption 恢复。
- schema v2 的停止身份是完整集合：`pid`、`processCreationTime`、`executablePath`、
  `serviceCommandLine`、`instanceDirectory`。任一缺失、live command line 不可读、
  或 command line 不含本实例唯一目录，都判 UNKNOWN/MISMATCH，**不 kill、不清理**。
  schema v1 legacy 记录保留原有较窄的 wrapper 身份规则，不做静默升级。
- PID 被复用时（creation time mismatch）绝不 `taskkill` 外部进程；只允许把原服务已消失
  证明成立后的记录写成 `stopped` tombstone，并在下一次 activation 重新确认后删除
  record + token。
- Reaper 无法读取 VS Code SecretStorage，因此它**不删除 launch token**：reaper 证明服务
  已消失后写 `stopped` tombstone；下一次 activation 的 `cleanupStoppedInstances()` 在
  同一 claim 下再次探测身份，证明 gone 后一次性删除 record 与 token。

### D10：状态机与失败路径

| 状态 | 含义 | 可 adoption | 可被 reaper 停止 |
|---|---|---|---|
| `running` | 本窗口已验证并持有实例 | 是（本窗口 or 已死亡窗口+stale heartbeat） | 否（post-claim 复核直接退出） |
| `dormant` | Extension Host dispose，等待 grace/adoption | 是 | 是（claim 内、身份完整、heartbeat 过期） |
| `cleanup-pending` | 停止尝试但未被证明 gone（kill 失败/未确认/探测 UNKNOWN/身份缺失） | 是（token 仍可证明时） | 否（reaper grace 只对 `dormant`） |
| `stopped` | Reaper 已证明服务消失的 tombstone | 否 | 否 |
| `stale` | 身份 mismatch（recycled PID 等） | 否 | 否 |

失败路径统一 fail-closed：claim busy → 不 adoption、不 kill；claim 不可用 → 不 kill；
身份 UNKNOWN/缺失 → 保留 record+token；taskkill 失败或退出未确认 → 保留 record+token；
PID 复用 → 不触碰外部进程；只有"原服务身份已不存在"被证明后才允许记录/token 清理。

本设计对应的真实 GUI、Windows 进程树与自动化证据见
[`docs/evidence/vscode-lifecycle/`](../evidence/vscode-lifecycle/README.md) 与
[`docs/evidence/vscode-reaper-race/`](../evidence/vscode-reaper-race/README.md)。

## 3. 代码位置

| 文件 | 职责 |
|---|---|
| `vscode-extension/chat/instances.js` | `probeWindowsListener`、`inspectAuthority`、`serviceRecordFields`、`verifyInstance` 状态机、schema v2 完整身份校验、`resolveStopTarget`、`stopVerified`（taskkill 退出码 + 退出复探）、`cleanupStoppedRecord`、registry |
| `vscode-extension/chat/instance-claim.js` | per-instance 跨进程 claim：Windows 命名 mutex（经 helper）、嵌套引用计数、fencing、非 Windows 有界 lease fallback |
| `vscode-extension/resources/claim-instance.ps1` | Extension Host 侧的短生命周期 mutex holder（父进程消失/释放标记 → `ReleaseMutex`） |
| `vscode-extension/chat/view.js` | 启动时记录服务身份；claim 内 adoption（先持久化 running 再报告成功）；claim 内 janitor/Stop；`cleanupStoppedInstances` tombstone 清理；dispose/Reaper spawn |
| `vscode-extension/core.js` | 激活时调用 `adoptOnActivation()` |
| `vscode-extension/resources/reap-instance.ps1` | 同一命名 mutex、post-claim 最新记录读取、schema v2 完整身份、taskkill 退出码 + 退出复探、tombstone/cleanup-pending |
| `vscode-extension/test/unit/claim.cjs` | 真实跨进程 mutex 竞态与崩溃恢复测试（Windows） |
| `vscode-extension/test/windows/instance-lifecycle.cjs` | 原有真实 Windows 进程树测试 |
| `vscode-extension/test/windows/reaper-race.cjs` | 生产 Reaper + 生产 claim 的真实进程确定性竞态/失败路径测试 |
| `vscode-extension/test/gui/acceptance.cjs` | 真实 GUI `restartLifecycle` 等验收（PR #18 已通过，本轮未重跑） |

## 4. 异常路径

| 场景 | 行为 |
|---|---|
| PID 被其他进程复用 | `probeRecordIdentity` 报 MISMATCH；不 taskkill；schema v2 tombstone/保留记录，只有证明原服务消失才清理 |
| 原服务端口被其他进程占用 | `inspectAuthority` 报 `foreign`；若记录进程已证明 gone，清理记录与 token 后新建（`--port 0`，不杀外部进程）；若记录进程仍 VERIFIED 而端口归属不明，Stop 被 `blocked` |
| 服务无响应 / token 请求传输失败 | `unverified`，拒绝新建，记录保留供下次重试；不杀活实例 |
| token 被明确拒绝（无 cookie） | `unverified`，拒绝新建；活实例不被杀，需用户显式 Stop |
| Reaper 读到旧 `dormant` 后 adoption 已写 `running` | Reaper 在 claim 内重新读取到 `running`，直接退出，不杀 |
| Reaper 先取得 claim | adoption 获取 claim 失败 → `INSTANCE_UNVERIFIED`（不报告成功、不启动第二实例） |
| `taskkill` 退出码非 0 | 保留 record + token，持久化 `cleanup-pending`，重新探测身份且不假定失败/成功 |
| `taskkill` 退出码 0 但服务仍存活 | 不清理；保留 record + token，`cleanup-pending`（退出码不是证明） |
| CIM 探测失败 / 命令行为空 | UNKNOWN → 不 kill、不清理，保留 record + token |
| 非 ASCII 实例路径（CJK 用户目录等） | Reaper 显式 UTF-8 读取 record；不 mojibake、不写坏身份；真实进程测试覆盖 |
| claim 等待超时（活 owner 持有） | Reaper 退出，不 kill、不改写记录 |
| Node 侧 claim 丢失（helper 崩溃） | Stop 在执行 kill 前 fencing 失败 → `cleanup-pending`，不 kill |
| 身份字段缺失 | UNKNOWN（reason 指出缺失字段）→ 不 kill、不清理；启动时也不再写入不完整 v2 记录 |
| command line mismatch + 外部 listener | 不能证明原服务消失 → Stop 被 blocked，不清理 record/token |
| schema v2 缺 `instanceDirectory` | `resolveStopTarget` 直接 `record-identity-incomplete`，不做 listener 静默修复 |
| 进程异常退出后锁残留 | 内核 mutex 自动 abandon/释放；下一 waiter 恢复，永不永久阻塞 |
| 状态文件损坏 | registry 忽略该记录（无身份可证明），不会据此杀进程 |
| 记录缺少 creation time | 永不判 VERIFIED，因此永不被杀 |
| launcher 不存在 / 启动失败 | 启动失败，不写记录；错误包含 launcher 诊断 |
| 首次实例 `profiles` 目录不存在 | 启动前显式创建 `<home>/profiles`，避免 DSH `mkdtemp` ENOENT |

## 5. 行为测试映射

| 场景 | 测试 |
|---|---|
| 首次启动只创建一个实例 | `chatOpen` + `restartLifecycle` 记录断言 |
| Host 正常重启恢复原实例 | `acceptance.cjs reloadHost`（PR #18 已通过，本轮未重跑） |
| Host 连续重启两次仍一个实例 | `restartLifecycle` 第二次重启（PR #18 已通过，本轮未重跑） |
| Node 服务存活、wrapper 消失 | `restartLifecycle` + Windows `wrapper gone` 测试 |
| 服务已退出 | `killRestart`、`stopRestored`（PR #18 已通过，本轮未重跑） |
| PID 被复用 | Windows `a recycled PID is never adopted or killed` + reaper-race `PID reuse` |
| 端口被占用 | Windows `a foreign owner of the recorded authority is refused` |
| 用户主动关闭 | `stopRestored`（PR #18）；`stopOwnHost` 单元策略 |
| 扩展重新启用无 orphan | `restartLifecycle` 服务进程计数 + reaper 三重验证测试 |
| Session 继续使用 | `reloadHost` / `restartLifecycle` 前后 `localStorage` session 对比（PR #18） |
| adoption 抢先：Reaper 已见 `dormant`，adoption 写 `running` 后 Reaper 退出 | `reaper-race` `adoption wins`（生产脚本 + 生产 claim + 真实进程） |
| Reaper 先取得 claim，adoption 被拒绝 | `reaper-race` `reaper wins` |
| 锁持有者崩溃后可恢复 | `claim.cjs` 跨进程 mutex + `reaper-race` 崩溃恢复测试 |
| claim 等待超时不得 kill | `reaper-race` `claim-timeout` |
| Node 侧 claim 丢失不得 kill | appearance `Node-side fencing` 单测 |
| helper 输出 `ERROR` 不得视为获得 claim | `claim.cjs` `unexpected helper answer` |
| 非 ASCII 实例路径 | `reaper-race` `non-ASCII instance path`（真实 CJK 目录 + 生产脚本） |
| 损坏的 command line + foreign listener 不得清理 record/token | appearance `proven-gone process facts` 单测 |
| `taskkill` 失败保留 record/token | `reaper-race` `taskkill failure` + appearance 单测 |
| `taskkill` 成功但服务存活保留 record/token | `reaper-race` `taskkill success without confirmed exit` + appearance 单测 |
| 身份缺失不停止不清理 | `reaper-race` `missing identity` + appearance 单测 |
| CIM 探测失败 / command line 不可读 | appearance 单测（真实 Reaper 注入困难，记为 PARTIAL） |
| schema v2 tombstone 只在证明 gone 后删除 record+token | `reaper-race` `reaper wins` + appearance `cleanupStoppedRecord` 单测 |

## 6. 影响范围

- 只改 VS Code 扩展与其测试；不修改 DSH 上游。
- 记录仍为 schema v2；新增持久化状态 `cleanup-pending`、`stopped`（tombstone）与
  `cleanupReason` / `lastStopAttempt` / `stopProof` 诊断字段，不改变已有字段语义。
- 新增每个实例一个 Windows 命名 mutex（内核对象，无磁盘文件）；registry 目录会短暂出现
  helper release 标记与 `*.reaper.log` 日志，均不参与决策。
- 120 s Reaper grace 保持不变。
- 不改变 DSH 启动参数、DSH_HOME 隔离、launch token 认证、主题 companion 或 UI 布局。
- 不新增后台常驻 supervisor：claim helper 只在一次临界区内存在；仍是"扩展启动 DSH + 记录
  身份 + 恢复"架构。


## 9. 最终整合构建复核（2026-12-09）

本节记录 JavaScript 版本收敛到 main 前的最终复核；§1–§7 的设计与实现保持不变。

- **代码基线**：PR #26 分支 `fix/reaper-race-safe-issue-25` 的 `d98bdc1`（base `dfee4c3`）。
  该提交只修正打包后 claim helper 的路径解析，不改变 §D1–§D10 的任何生命周期语义。
- **新发现的打包缺陷（不属于 Issue #29 的延期项）**：`chat/instance-claim.js` 的默认
  `helperScriptPath()` 从 `__dirname` 解析 `resources/claim-instance.ps1`。Node bundle 由
  esbuild 输出到 `dist/node`，因此打包后该路径变成 `dist/resources/claim-instance.ps1`（不存在），
  helper 从未被启动，`acquireWindowsClaim()` 在同一个 tick 返回 `claim-unavailable`，导致
  Extension Host 重启后的恢复、adoption 与 Stop 全部 fail-closed（`INSTANCE_UNVERIFIED`）。
  修复：`chat/view.js::acquireInstanceClaim()` 通过 `extensionResourcePath("claim-instance.ps1")`
  传入 `helperScript`（与 detached reaper 的解析方式一致），并在 `test/unit/appearance.cjs` 增加
  源码断言。修复前在真实打包 VSIX 上可复现失败；修复后 Windows GUI 复核通过。
- **验证**：Windows 11 x64、VS Code Desktop 1.149.0、DSH 0.2.2-rc.5 的真实 GUI 复核与
  `npm run test:windows` 结果见 `docs/evidence/integration/README.md`。
- **Issue #29 状态**：三项（Reaper authority-listener 复核、stopRecord fresh-read null、
  cleanupStoppedRecord MISMATCH 收窄）保持 **DEFERRED / 未修复**，不阻塞本次 main 收敛，
  修复工作纳入 `docs/refactor/typescript-architecture-checklist.md` §11。
