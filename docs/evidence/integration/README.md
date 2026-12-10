# SKILL Studio JavaScript 版本整合记录（2026-12-09）

状态：**MERGED 到 `main` `f3cf894`（2026-12-10）；合并后 main 复验 PASS**
范围：把已完成的 SKILL Studio VS Code 扩展堆叠 PR（#13 → #14 → #18 → #26）同步、验证并收敛到 `main`；
不包含 TypeScript 架构重构，不包含 Issue #29 的代码修复。
代码基线：`fix/reaper-race-safe-issue-25` 分支 `d98bdc1`（PR #26 tip）；文档提交在其之上。
关联：[Issue #29](https://github.com/odango-chan/dsh-skill-studio/issues/29)（DEFERRED）、
[PR #13](https://github.com/odango-chan/dsh-skill-studio/pull/13)、
[PR #14](https://github.com/odango-chan/dsh-skill-studio/pull/14)、
[PR #18](https://github.com/odango-chan/dsh-skill-studio/pull/18)、
[PR #26](https://github.com/odango-chan/dsh-skill-studio/pull/26)、
TypeScript 重构清单 [`docs/refactor/typescript-architecture-checklist.md`](../../refactor/typescript-architecture-checklist.md)。

> 本记录只声明已经验证的事实。标记 PARTIAL 的项目不是 PASS。Issue #29 的已知缺陷仍未修复。

## 1. 当前 PR 依赖关系与最终 Head

```text
main 5aaefa9
  └── PR #13 feat-vscode-dsh-chat          fe5a098
       └── PR #14 feat-unified-studio-suite e01b999
            └── PR #18 feat/vscode-ui-round dfee4c3
                 └── PR #26 fix/reaper-race-safe-issue-25  d98bdc1
```

| PR | 分支 | base | 同步前 head | 最终 head | 状态 |
|---|---|---|---|---|---|
| #13 | `feat-vscode-dsh-chat` | `main` | `cf2c1e3` | **`fe5a098`** | OPEN / Draft / MERGEABLE |
| #14 | `feat-unified-studio-suite` | `feat-vscode-dsh-chat` | `66508db` | **`e01b999`** | OPEN / Draft / MERGEABLE |
| #18 | `feat/vscode-ui-round` | `feat-unified-studio-suite` | `c3b6945` | **`dfee4c3`** | OPEN / Draft / MERGEABLE |
| #26 | `fix/reaper-race-safe-issue-25` | `feat/vscode-ui-round` | `71f6146` | **`d98bdc1`** | OPEN / Draft / MERGEABLE |

- 每个 PR 的 `baseRefOid` 都等于其父分支 head，链 `main ← #13 ← #14 ← #18 ← #26` 成立。
- 每个子 head 都包含父 head（线性堆叠），因此逐层合并不会产生功能性冲突。
- `main` = `5aaefa9`（PR #27 的 squash 合并），未被改动。

## 2. 本轮同步与冲突解决记录

每个 PR 只做“把父分支最新 head 合并进本分支”的同步，不重写历史、不删除已有功能。

| PR | 同步提交 | 合并内容 | 冲突 / 解决 |
|---|---|---|---|
| #13 | `fe5a098` | `main 5aaefa9` | `vscode-extension/resources/skill-studio.svg` 的 add/add 冲突：保留 main 已合入的浅色图标（blob `bd29bb75…`），丢弃分支上旧的硬编码 teal 版本；`docs/FD/assets/studio-mark.svg` 自动合并取 main 版本。 |
| #14 | `e01b999` | `fe5a098` | 无冲突（仅带入 2 个 SVG 变更）。 |
| #18 | `dfee4c3` | `e01b999` | 无冲突；内容为 no-op（两侧都是 `bd29bb7…`），仅记录正确 ancestry。 |
| #26 | `e4088f2` | `dfee4c3` | 无冲突（仅带入 2 个 SVG 变更）。 |
| #26 | `d98bdc1` | 打包 claim helper 路径修复 | 见 §5；不属于 Issue #29。 |

四个同步后的 head 与同步前 head 的差异**只有**上述 2 个 SVG（#18 为空差异）；
逐文件审计（`git diff --name-status`）无删除、无意外文件、无冲突标记、无 `.orig/.rej`。

## 3. CI 结果（GitHub Actions「VS Code Extension」）

| PR | head | run | 结果 |
|---|---|---|---|
| #13 | `fe5a098` | [48276521017](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48276521017) | `verify` **success** |
| #14 | `e01b999` | [48276615365](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48276615365) | `verify` **success** |
| #18 | `dfee4c3` | [48277121654](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48277121654) | `verify` **success** / `windows-process` **success** |
| #26 | `e4088f2` | [48277428348](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48277428348) | `verify` **success** / `windows-process` **success** |
| #26 | `d98bdc1` | [48282258343](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48282258343) | `verify` **success** / `windows-process` **success** |

`verify` = build + manifest/theme parity + unit（4 套件）+ Web Extension Host + Desktop Extension Host + VSIX 打包与内容断言；
`windows-process` = 真实 Windows 进程树/claim/reaper 测试。
CI PASS 不等于语义验收：见 §5、§6 的真实 GUI 复核与 PARTIAL 项。

## 4. 本地完整验证（代码基线 `d98bdc1`，Windows 11 x64）

| 命令 | 结果 |
|---|---|
| `npm run build` | PASS（node + web 两个 bundle） |
| `npm run check` | PASS（theme artifacts up to date；manifest checks passed） |
| `npm run test:unit` | **4/4 suites**（transport 14/14、claim 5/5、appearance 115/115、tool-evidence 10/10） |
| `npm run test:windows` | **5/5 claim + 6/6 真实 Windows 进程树 + 10/10 reaper race**（含 CJK 实例路径 UTF-8 用例） |
| `npm run package:vsix` | PASS（33 files，130.75 KB） |

> 本地 `check` 在 CRLF checkout 环境下会误报 theme artifact stale；以 LF checkout
> （`core.autocrlf=false` + 重新检出）为准，Linux CI 上 theme `--check` 通过。

## 5. 真实 Windows GUI 回归（最终构建）

环境：Windows 11 x64；VS Code Desktop **1.149.0**（`fd90a6deb0`）；DSH **0.2.2-rc.5**；
扩展 `odango-chan.skill-studio 0.4.0`，由 `d98bdc1` 源码打包的 VSIX 安装到隔离
`--user-data-dir` / `--extensions-dir`；驱动 `vscode-extension/test/gui/acceptance.cjs`（CDP，真实 Command Palette 按键）。
证据目录：[`docs/evidence/vscode-lifecycle/final-integration/`](../vscode-lifecycle/final-integration/README.md)。

### 5.1 首次打包复核发现并修复的缺陷（BLOCKER，非 Issue #29）

`chat/instance-claim.js` 默认从 `__dirname` 解析 `resources/claim-instance.ps1`。esbuild bundle 运行在
`<ext>/dist/node`，打包后路径变成 `<ext>/dist/resources/claim-instance.ps1`（VSIX 中不存在）。
结果是 claim helper 从未启动，`acquireWindowsClaim()` 立刻返回 `claim-unavailable`，
`restore/adopt/stop` 全部 fail-closed（`INSTANCE_UNVERIFIED`）——真实打包构建在 Extension Host
重启后无法恢复仍存活的 DSH 服务。该缺陷在 `71f6146` 即存在，同步本身没有引入，CI 也未覆盖
（`test:windows` 跑未打包源码、desktop host 测试跑 Linux lease fallback、GUI 不在 CI）。

修复：`chat/view.js::acquireInstanceClaim()` 通过 `extensionResourcePath("claim-instance.ps1")`
传入 `helperScript`（与 reaper 脚本解析方式一致），`test/unit/appearance.cjs` 增加源码断言。
独立复核用真实打包 bundle 做了 A/B：修复前 `{"ok":false,"reason":"claim-unavailable"}`，
修复后 `{"ok":true,"backend":"win32-mutex"}`。
提交：`d98bdc1`；CI run 48282258343 通过。

### 5.2 GUI 结果

| 检查 | 结果 | 证据 |
|---|---|---|
| DSH 正常启动与连接（真实 DSH 客户端渲染 + 绑定工作区） | **PASS** 3/3 | `rerun-chatOpen.json` |
| 真实 Agent 回复（BLUE_42） | **PASS** 1/1 | `rerun-agent.json`, `08-real-agent-reply.png` |
| 仅杀 `cmd.exe` launcher 后服务仍存活；Extension Host 重启恢复同一实例 | **PASS（实例身份）**；对话重新渲染 **PARTIAL** | `rerun-restartLifecycle.json`, `clean-rerun-restartLifecycle.json`, `17-wrapper-gone-two-restarts.png` |
| 普通 Extension Host reload 恢复同实例、同 Session | **PASS** 2/2 | `rerun-reloadHost.json`, `13-after-reload.png` |
| Stop 停止已验证进程并清理记录；重开启动新实例 | **PASS** 2/2 | `rerun-stopRestored.json`, `15-stop-and-restart.png` |
| 两窗口实例隔离（不同 instanceId / home / port，两个 frame 均存活） | **PASS** 2/2 | `rerun-twoWindows.json`, `12-two-windows.png` |
| 关闭一个窗口仅清理自己的实例 | **PARTIAL** | 同一 `rerun-twoWindows.json`：60 s 内第二个窗口关闭/记录清理未完成 |
| 主题（浅色 workbench） | **PASS** 1/1 | `rerun-themeLight.json`, `clean-rerun-themeLight.json`, `01-workbench-light.png` |
| 主题（深色 DSH token 实时切换） | **PASS** 2/2（干净 profile；`#15171b` / `#e6ebf2` / `#2c313a`） | `clean-rerun-themeDark.json`, `clean-state-dark.json`, `clean-04-chat-dark.png` |
| Markdown Preview（原生编辑器 + 侧边预览 + 实时更新 + 不重复 + 非 Markdown 无入口） | **PASS** 7/7 | `rerun-markdown.json`, `17-…`～`21-…png` |
| 关闭/重开 Chat 保持同一 Session 与同一实例 | **PASS** 2/2 | `rerun-session.json` |

说明（如实披露）：

- `restartLifecycle` 在两次独立运行（首轮多步序列 + 干净 profile 复跑）中均为 **3/4**。
  两次失败项都只是“重启后 transcript 尾部仍包含字面量 `BLUE_42`”这一断言；同一项记录的 payload
  同时证明 `instanceId`、service PID、DSH session 完全一致，且第二次连续重启均为 **1/1 PASS**。
  干净 profile 复跑时第一次重启后的 DSH frame 停在 workspace 选择页（session id 已保留，
  但对话内容需要重新选择/加载后才渲染）——因此“同一会话身份”是 PASS，“重启后对话立即重新渲染”
  如实标记 **PARTIAL**，不伪造成 PASS。
- `twoWindows` 的唯一失败项是“关闭第二个窗口后 60 s 内记录清理完成”，这是**本仓已有的已知 PARTIAL**，
  不是本轮同步引入；两窗口隔离本身（核心诉求）为 PASS。
- 首轮 `themeDark` 在两个窗口/Stop 之后的受污染窗口上失败（读到的 token 未落品牌值）；干净 profile 复跑
  2/2 PASS，证明主题同步本身正确，首轮失败是测试态污染。
- GUI 验收是 Windows-only、手工驱动，未纳入 CI；这是已知流程缺口（见 §8）。

## 6. 最终 VSIX 与 SHA-256

- 源码：`4379d6e`（docs-only 提交；`git diff --stat d98bdc1 HEAD -- vscode-extension` 为空，
  即扩展代码与 `d98bdc1` 完全相同）
- 最终重建产物：`skill-studio-0.4.0.vsix`，**133884** bytes，33 files
  - SHA-256：`B717AF36AAE05374FFCB11E8864874B93BE55440146F71AEBBE81E6F854D73C2`
- GUI 验收使用的构建（在同一代码基线 `d98bdc1` 上更早打包）：同样 **133884** bytes
  - SHA-256：`F93F7D874D76D88C395279EB9F5338CB8385AA6403C3607DFBE479D9CEB878F9`
  - 该构建安装在验收 profile `C:\dsh-reg3\extensions\odango-chan.skill-studio-0.4.0`，其
    `dist/node/extension.js` = `07b6173a…`、`dist/web/extension.js` = `879a53f0…`，
    与最终重建产物的两个 bundle **逐字节一致**。
- 说明：`vsce package` 的 ZIP 元数据（时间戳等）不是确定性的，因此同一代码两次打包的**文件哈希不同**；
  代码来源以 git 提交 `4379d6e`/`d98bdc1` 和 bundle 哈希为准，而不是 ZIP 哈希。
  两个产物都保存在 `.gitignore` 的 `artifacts/` 下（`skill-studio-0.4.0-4379d6e.vsix` 为最终重建）。


## 7. main 整合方式与结果

`origin/main` 在授权后已从 `5aaefa9` 逐层合并为 **`f3cf894`**（见 §13）；合并前先在一次性 worktree 中做了同样的顺序合并模拟。

先用一次性 worktree 在本地模拟按序合并 `main` ← #13 ← #14 ← #18 ← #26：
4 个 merge commit 顺序正确、全程无冲突，最终 tree 与 `e4088f2` **完全一致**
（`git diff --stat e4088f2 HEAD` 为空，tree `52d8a659…`）。
`d98bdc1` 只比 `e4088f2` 多 2 个 `.js` 文件（`chat/view.js`、`test/unit/appearance.cjs`），
对扩展内容再做一次顺序合并同样只产生这些差异。
结论：按 GitHub 依赖逐层合并（#13 → #14 → #18 → #26）即可，不需要额外集成 PR，
也不会丢失提交历史或功能。

文档提交只改 `docs/**`，不影响已交付 VSIX；校验命令：
`git diff --stat d98bdc1 HEAD -- vscode-extension` 应为空。

## 8. 已知限制 / PARTIAL / 后续事项

1. **Issue #29 仍未修复**（三项：Reaper schema-v2 authority-listener 复核、`stopRecord` fresh-read null、
   `cleanupStoppedRecord` MISMATCH 收窄）。Issue 保持 OPEN + `bug` + `deferred`；不在本轮 JavaScript
   版本修复，纳入 TypeScript 重构。
2. **两窗口关闭清理**：关闭第二个窗口后 60 s 内记录清理未完成（已知 PARTIAL）。
3. **GUI 验收不在 CI**，且 CI 不构建/校验打包后的 Node entry——正是它让 §5.1 的打包 claim 路径缺陷漏过。
   后续 TypeScript 阶段应增加“打包布局下 claim 可用”的测试（不需要新的测试体系，只需在现有
   windows/unit 套件上补一个打包路径用例）。
4. **主题深色验证依赖干净 profile**：受多窗口/Stop 干扰时会读到非品牌 token；产品侧行为在干净实例上正确。
5. 仓库内旧证据中的 VSIX 大小/SHA-256 属于历史构建；本轮最终构建以 §6 为准。
6. 历史文档（`docs/poc/vscode-unified-studio.md` §9.4、`docs/evidence/vscode/ui-round/after/**`）中
   “reload 恢复未通过”的文字保留为历史记录，已加 SUPERSEDED 标注并指向本记录。
7. 未打 Tag、未发布、未合并、未创建 Issue #29 的修复 PR（PR #27 是既有的无关图标修复，已合并）。

## 9. Issue #29 延期记录

- 2026-12-09 负责人决定：Issue #29 保持 **OPEN**，保留 `bug` 标签，新增 `deferred` 标签，标记
  **Deferred / Non-blocking**；不作为本轮 main 整合的合并门禁；不创建堆叠修复 PR；不为它修改当前
  JavaScript 实现；计划在 TypeScript 架构重构期间统一处理。
- 这不代表 Bug 已修复；本记录与交付说明不得声称这些问题不存在。
- 修复方向与代码锚点见 [`docs/refactor/typescript-architecture-checklist.md`](../../refactor/typescript-architecture-checklist.md) §11。

## 10. TypeScript 架构重构准备

清单：[`docs/refactor/typescript-architecture-checklist.md`](../../refactor/typescript-architecture-checklist.md)。
覆盖：Extension Host 类型体系、Node/Web Host 边界、DSH Companion、Instance Lifecycle、
Process Identity、Mutex/Reaper、Shared Contracts、测试与构建体系、VS Code Extension API 类型约束；
含 P0–P6 阶段与验证门、Issue #29 的三项待办、以及需要负责人决策的开放问题。
本轮不实施任何 TypeScript 重构。

## 11. 独立复核（两轮）

- **Round 1 独立代码复核**：`BLOCKER(S) FOUND` —— 唯一 BLOCKER 即 §5.1 的打包 claim helper 路径
  （非同步引入、非 Issue #29）；在 `d98bdc1` 上复验通过，其余同步审计/差异审计/测试/图标检查均 PASS。
  非阻塞备注：CI 未覆盖打包 bundle、workflow push 触发器历史遗留、launcher stdout 可能含一次性 launch URL
  （仅本地输出）、未提交 `package-lock.json`。
- **Round 2 独立整合复核**：`PASS with disclosed PARTIALs` —— 独立复现全部 head/CI/树等价/VSIX 哈希/
  未合并事实；无合并阻塞；指出文档一致性问题（历史文档宣称恢复未通过、旧 VSIX 哈希、过期 CI 引用），
  已通过 SUPERSEDED 标注与本记录修正。

## 12. 交付清单对照

| 要求 | 位置 |
|---|---|
| 1. 依赖关系与整合结果 | §1、§7 |
| 2. 每个 PR 最终 Head | §1 |
| 3. 同步/冲突解决记录 | §2 |
| 4. 完整 CI 结果 | §3 |
| 5. Windows GUI 回归结果 | §5（含 PARTIAL 说明） |
| 6. 最终 VSIX 与 SHA-256 | §6 |
| 7. main 整合结果 | §7、§13（已合并：`main` = `f3cf894`） |
| 8. Issue #29 延期记录 | §9 |
| 9. TypeScript 架构重构准备清单 | §10 + `docs/refactor/…` |

## 13. 合并结果（2026-12-10）

在负责人明确授权后，四个 PR 按依赖顺序以 merge commit 合并到 `main`
（保留提交历史，未 squash、未删分支、未打 Tag、未发布）：

| PR | merge commit | 合并时间 (UTC) |
|---|---|---|
| #13 | `c7b319a` | 2026-12-10T01:22:28Z |
| #14 | `0bde347` | 2026-12-10T01:23:10Z |
| #18 | `f0eb145` | 2026-12-10T01:23:51Z |
| #26 | `f3cf894` | 2026-12-10T01:24:30Z |

- `main` = **`f3cf894`**；其 tree（`d8a927c3…`）与合并前 PR #26 head `cfdb282` 的 tree 完全一致。
- 合并后 main 本地复验：`npm run build` / `check` PASS；`test:unit` 4/4 suites；
  `test:windows` = claim 5/5 + instance-lifecycle 6/6 + reaper race 10/10；VSIX 133884 bytes。
- main VSIX SHA-256：`EA1519F67DE4194BDC75D28B952ED438154A38E068D9C62EFC81ACC4815A8844`
  （ZIP 元数据非确定性；两个 dist bundle 与 GUI 验收构建逐字节一致）。
- 仓库的 `VS Code Extension` workflow 不对 `main` 触发，因此 main 上以上述本地复验为准。
- Issue #29 保持 OPEN + `bug` + `deferred`，三项缺陷仍未修复，按计划进入 TypeScript 重构。
