# DSH 实例生命周期与 Extension Host 重启恢复

状态：IMPLEMENTED（待独立复核）
范围：`vscode-extension` 的本地 DSH 实例登记、恢复、停止、清理；不修改 DSH 上游。
关联：PR #18；PR #21 合并提交 `c14634d`；Issue #15。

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

本设计对应的真实 GUI、Windows 进程树与自动化证据见
[`docs/evidence/vscode-lifecycle/`](../evidence/vscode-lifecycle/README.md)。

## 3. 代码位置

| 文件 | 职责 |
|---|---|
| `vscode-extension/chat/instances.js` | `probeWindowsListener`、`inspectAuthority`、`serviceRecordFields`、`verifyInstance` 状态机、`resolveStopTarget`、`stopVerified`、registry |
| `vscode-extension/chat/launcher.js` | 启动 wrapper；`DshHostProcess` 不改变 DSH 上游 |
| `vscode-extension/chat/view.js` | 启动时记录服务身份、恢复/接管、停止、wrapper exit、reaper、诊断 |
| `vscode-extension/core.js` | 激活时调用 `adoptOnActivation()` |
| `vscode-extension/resources/reap-instance.ps1` | 对服务 PID 做三重身份验证后停止 |
| `vscode-extension/test/windows/instance-lifecycle.cjs` | 真实 Windows 进程树测试 |
| `vscode-extension/test/gui/acceptance.cjs` | 真实 GUI `restartLifecycle` 验收 |

## 4. 异常路径

| 场景 | 行为 |
|---|---|
| PID 被其他进程复用 | `probeRecordIdentity` 报 MISMATCH；无 token 证明 → `unverified`，不采用、不杀 |
| 原服务端口被其他进程占用 | `inspectAuthority` 报 `foreign`；若记录进程已证明 gone，清理记录与 token 后新建（`--port 0`，不杀外部进程）；若记录进程仍 VERIFIED 而端口归属不明，Stop 被 `blocked`，不以 PID 猜测 |
| 服务无响应 / token 请求传输失败 | `unverified`，拒绝新建，记录保留供下次重试；不杀活实例 |
| token 被明确拒绝（无 cookie） | `unverified`，拒绝新建；活实例不被杀，需用户显式 Stop |
| 状态文件损坏 | registry 忽略该记录（无身份可证明），不会据此杀进程 |
| 记录缺少 creation time | 永不判 VERIFIED，因此永不被杀 |
| launcher 不存在 / 启动失败 | 启动失败，不写记录；错误包含 launcher 诊断 |
| 首次实例 `profiles` 目录不存在 | 启动前显式创建 `<home>/profiles`，避免 DSH `mkdtemp` ENOENT |

## 5. 行为测试映射

| 场景 | 测试 |
|---|---|
| 首次启动只创建一个实例 | `chatOpen` + `restartLifecycle` 记录断言 |
| Host 正常重启恢复原实例 | `acceptance.cjs reloadHost` |
| Host 连续重启两次仍一个实例 | `restartLifecycle` 第二次重启 |
| Node 服务存活、wrapper 消失 | `restartLifecycle` + Windows `wrapper gone` 测试 |
| 服务已退出 | `killRestart`、`stopRestored` |
| PID 被复用 | Windows `a recycled PID is never adopted or killed` |
| 端口被占用 | Windows `a foreign owner of the recorded authority is refused` |
| 用户主动关闭 | `stopRestored` |
| 扩展重新启用无 orphan | `restartLifecycle` 服务进程计数 + reaper 三重验证测试 |
| Session 继续使用 | `reloadHost` / `restartLifecycle` 前后 `localStorage` session 对比 |

## 6. 影响范围

- 只改 VS Code 扩展与其测试；不修改 DSH 上游。
- 记录文件 schema 从 1 升到 2，旧记录只读兼容并在成功恢复后原地升级。
- 不改变 DSH 启动参数、DSH_HOME 隔离、launch token 认证、主题 companion 或 UI 布局。
- 不新增后台常驻 supervisor；仍是“扩展启动 DSH + 记录身份 + 恢复”架构，避免额外进程层。
