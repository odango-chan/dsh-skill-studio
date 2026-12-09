# SKILL Studio 架构决策检查点

> 状态：**LIVING DRAFT（持续更新的决策记录，尚未冻结）**  
> 日期：2026-12-09  
> 用途：跨会话保存已经达成的架构共识，作为后续重新审视和详细设计的统一入口。  
> 重要边界：本文不是最终架构冻结，也不构成启动重构、迁移、合并或发布的授权。

## 1. 如何使用本文

本文记录跨项目、跨模块的共同决策，不替代各功能的详细设计、上游规范或代码事实。

状态标记：

- **已确认**：用户已明确认可的产品方向或架构约束。
- **目标 / 待验证**：方向已提出，但仍需结合最新代码、DSH 上游接口或实机验证。
- **暂缓**：明确不在当前阶段实施。

当本文与旧设计文档存在冲突时，不要机械地把旧文档当作当前决策，也不要未经审查直接批量改写旧文档。PR #21 的主题整改范围现已完成，但仍受 stacked base 的 PR #18 功能阻塞影响；应先解决 PR #18，再基于最新 main、整条分支链和真实上游 API 做一次整体核对，最后统一修订详细文档。

相关背景文档：
- [总体架构](../architecture/总体架构.md)
- [既有能力盘点](00-existing-capability-inventory.md)
- [产品与功能重组](01-product-functional-reorganization.md)

上述文档包含较早阶段的产品结构、实现快照和详细设计，其中部分内容可能仍保留旧的 DSH 内嵌 Studio / Python-first 设想。它们是背景材料，不应未经核对就覆盖本文记录的较新方向。

## 2. 产品与系统边界

### 2.1 产品定位（已确认）

产品名称为 **SKILL Studio**。目标是以 VS Code 为 IDE、以 DSH 为 Agent 引擎，提供通用开发与专业 SKILL 创建/维护工作环境。

| 组成 | 权威职责 |
|---|---|
| VS Code | IDE；负责原生 Explorer、Editor、Terminal、Git、Diff、Markdown Preview 等开发体验 |
| DSH | 唯一 Agent 引擎；负责 Agent、Session、模型交互、Tools、Approval、Streaming 等 |
| SKILL Studio Extension | VS Code 侧集成；负责 DSH 生命周期接入、Workspace 绑定、传输适配、IDE Bridge 和主题适配 |
| DSH Companion | DSH 侧插件/扩展机制；承载主题、IDE 对接和 CA 模式所需的集成能力，不是独立产品概念 |
| Shared Workspace | VS Code 与 DSH 共同操作的唯一真实项目文件空间，不是独立服务或第二套存储 |
| ca-agent-next | CA 领域权威规范与执行体系的治理中心；拥有 CA-SL、Capability/Schema、Compiler、Runtime、Host、Provider 等正式边界 |

### 2.2 DSH 工作模式（已确认）

DSH 至少有普通模式和 **CA 模式**。

**CA 模式**是 DSH 的一种工作模式 / Agent Preset，不是独立 Agent 或独立产品。底层可以使用 DSH 插件机制提供提示词、知识、工具和工作流，但“插件”只是实现方式，不是用户面对的产品概念；产品、设计和交互统一使用“CA 模式”这一名称。

普通模式面向通用软件开发任务；CA 模式面向专业 SKILL 的创建、规范化、维护和优化。

### 2.3 不重复建设（已确认）

- 不建立第二套 Agent Loop、Session、Tools 或 Approval。
- 不重新实现 VS Code IDE、编辑器、终端、Git 或 Diff。
- 不在 SKILL Studio / Companion 内复制 CA Compiler、Runtime、Host 或 Provider 的权威实现。
- 不建立第二套 Workspace 文件系统、数据库、同步服务或消息总线。
- 不为尚未出现的需求提前引入复杂基础设施。

## 3. CA 模式的两类工作场景

### 3.1 已有成熟 SKILL 时：运行时生成

当已有 SKILL 的说明、知识和契约比较完善时，DSH 根据当前请求读取并使用该 SKILL，生成本次任务所需的执行步骤 / Procedure，再通过当前正式授权和执行入口完成任务。

约束：
- 这是运行时任务路径，不等同于创建一个新的 SKILL。
- 默认不把本次生成结果静默覆盖为持久化 Procedure。
- 是否固化、采用何种 Procedure 格式以及执行门禁，以当时冻结的 CA 规范和可用 Runtime 契约为准。

### 3.2 从少量需求创建 SKILL：CA 模式作者工作流

从少量自然语言需求出发，CA 模式协助：

1. 理解需求、Workspace 和已有 SKILL，判断创建、修改还是复用。
2. 先形成符合当前规范的 SKILL.md。
3. 基于专业知识、项目资料和正式 Schema / Capability 契约，补充所需的 References。
4. 按实际需要生成 Schema 引用、Procedure、测试和其他资源。
5. 调用正式检查、构建或执行能力验证，并如实报告结果与未验证事项。

不是每个 SKILL 都必须生成全部目录或文件；不得为了模板完整而创建无用占位内容。

### 3.3 CA 模式与执行体系的边界（已确认）

- DSH 负责 Agent 对话、上下文、工具调用和用户授权。
- CA 模式提供专业作者规范、提示词、知识、工具组合和工作流。
- ca-agent-next 及其对应仓库提供正式 CA-SL、Compiler、Runtime、Host、Provider 等权威契约和实现。
- CA 模式不内置 Compiler，不复制 Runtime，也不自行定义与冻结规范冲突的执行语义。

**当前阶段约束：** 当前确定性 E2E 仍沿用已冻结的 YAML / CA-SL 1.6.0 路线。Python Runtime Next 是独立推进的项目，不提前绑定到当前 E2E，也不因本架构记录而被取消或合并。

## 4. TypeScript 技术基线

### 4.1 源码语言（已确认方向）

TypeScript 是产品运行时代码的主要源码语言，目标覆盖：

- VS Code Extension。
- Node Host 与 Web Host 的业务逻辑。
- Shared Contracts。
- DSH Companion 源码（以 DSH 插件构建和加载机制支持为前提）。

例外与边界：

- MJS 可以用于构建、打包和仓库维护脚本；使用 MJS 本身不代表运行时代码偏离 TypeScript 基线。
- JavaScript Bundle 是构建产物，不是主要维护源码。
- 现有 CJS 测试可以分阶段迁移；不要求为满足扩展名统一而一次性重写所有测试。
- 不允许新增产品业务逻辑继续以 JavaScript 作为默认实现方式。

### 4.2 Node / Web 双 Host（目标 / 待验证）

- Desktop 使用 Node Extension Host，可承担本地 DSH 进程管理、Loopback 适配和本地资源访问。
- Web Extension Host 不具备 Node 进程管理能力，不能依赖 child_process、Node net/http 等专属 API。
- Node 与 Web 使用独立入口和构建配置。
- 共享 Application / Domain 逻辑不得直接导入 Node-only 模块。
- Windows Desktop 是当前主要验收环境；Web、Remote、WSL 后续独立适配，不提前拖累 Desktop 主线。

### 4.3 类型与运行时校验（已确认原则；具体工具待选）

TypeScript 类型不能替代跨边界运行时校验。进程、Webview、iframe、插件和 HTTP 消息都必须在接收边界验证实际数据。

目标要求：
- 严格类型检查。
- 版本化协议。
- 运行时 Schema 验证。
- Node / Web 构建边界检查。
- 构建产物可复现，生成文件与源码保持一致。

建议验证 TypeScript compiler 与 esbuild 的组合；具体 Schema 库（例如 Zod、TypeBox 或其他方案）尚未决定，不在本文中提前拍板。

## 5. Workspace、生命周期与 IDE Bridge

### 5.1 Shared Workspace（已确认）

VS Code 与 DSH 操作同一个真实项目目录。文件系统是唯一事实来源，不另建文件同步服务或数据库。

用户项目 Workspace 与 DSH_HOME / Runtime State 必须分离：
- Workspace：用户项目、SKILL、References、Scripts、Tests 等真实文件。
- DSH_HOME：Session、插件运行状态、日志、实例状态等 DSH 运行数据。

### 5.2 DSH 生命周期（目标 / 待验证）

目标是由 Extension 明确管理自己启动的 DSH 实例，并能在 Extension Host Reload 后安全恢复连接，而不是重复启动新实例。

需要验证和落实：
- 实例身份与进程身份校验，不能只依赖 PID。
- 每个 VS Code Window 的实例隔离策略。
- 每实例独立的运行目录和认证凭据。
- 使用 SecretStorage 等受支持机制保存敏感凭据。
- 不接管用户手动启动、且不属于 Extension 管理的 DSH 进程。
- Chat / Webview 的关闭与重开不应意外终止 DSH Session。

这些是目标约束，不代表当前所有场景均已实现或验收。

### 5.3 IDE Bridge（分阶段）

第一阶段只做可靠的文件导航：
- DSH 中点击文件后，在 VS Code 中打开。
- 支持行列定位和聚焦已有编辑器。
- 只允许访问授权 Workspace 内的文件。
- 拒绝路径穿越和不受支持的 URI Scheme。

第二阶段再做受控修改：
- ChangeSet / Proposed Diff。
- VS Code Diff Review。
- 用户确认后应用变更。
- 测试结果和实际变更证据回传。

不得先静默修改文件、再把 Diff 当作事后通知。具体 DSH 插件 API、消息通道和协议结构需要基于上游实际能力验证。

### 5.4 UI 原则（已确认方向）

- 优先使用 VS Code 原生 Explorer、Editor、Terminal、Git、Diff 和 Markdown Preview。
- DSH Chat 使用集成后的 DSH UI，不重新实现第二套 Chat。
- Markdown 预览优先复用 VS Code 原生 “Open Preview to the Side” 工作方式，并提供清晰的标题栏切换入口。
- 保持既定的两栏原则，不引入无意义的第三栏、重复 Header 或重复状态区。
- 具体 Side Bar、视图容器和官方 Chat 的可配置边界，以 VS Code 当前公开 API 和实机验证为准，不依赖未公开 API。

## 6. 跨模块协议与安全原则

建议统一管理以下内部契约：

| 契约 | 主要职责 |
|---|---|
| Instance / Lifecycle | DSH 实例身份、状态、启动、停止、恢复 |
| Workspace Binding | Window、Workspace Folder、授权范围 |
| IDE Bridge | 文件打开、定位、聚焦及后续 ChangeSet |
| Theme | DSH Token、字体、revision、apply / clear |
| CA 模式集成 | 模式入口、作者能力配置、知识与工具发现 |

共同要求：
- 明确协议版本和消息类型。
- TypeScript 类型与 Runtime Schema 一致。
- 在每个信任边界校验 source、origin、nonce / 凭据及 payload（按具体传输机制适用）。
- 拒绝无效或未知消息时 fail-closed，不产生部分副作用。
- 不把 payload 自报字段直接当成可信身份或可信 origin。
- 不复制 DSH、VS Code 或 ca-agent-next 已经拥有的外部协议；只定义本仓库负责的适配边界。

## 7. 明确暂缓与待决事项

以下内容不在当前架构基线中提前定案：

1. Runtime Schema 具体采用哪一个库。
2. DSH Companion 的最终打包粒度、加载方式和官方插件 API。
3. Node / Web 两套 Bundle 的具体构建配置和共享源码比例。
4. Loopback HTTP / WebSocket 的最终组合、认证与恢复协议。
5. 多根 Workspace 的完整支持范围。
6. IDE Bridge 的最终消息协议和 DSH 侧触发 API。
7. Web、Remote、WSL 与远程 DSH 的完整产品承诺。
8. CA 模式各类提示词、工具、知识包和 Reference 的详细组织方式。

这些事项应在对应阶段通过最小 POC、上游接口核对和测试决定，不应在没有证据时臆造。

## 8. 当前推进顺序与阻塞

### 8.1 当前顺序（2026-12-09 刷新）

1. **PR #21 已合入 PR #18 的功能分支**：三轮整改的 P2/P3 项全部完成，PR #21 于 2026-12-09 从 Draft 转 Ready 后合并到 `feat/vscode-ui-round`，没有合入 main。合并提交为 `c14634dbff54535b82ab3ba5e7ece44fdaa3f6a6`。
2. **已生成可安装的 0.4.0 测试 VSIX**：来自 Actions run `48215928686`，构建源 Head 为 `93e31b796c57d6634bc6cf42153e4d2d3df500c5`；该源提交与合并提交的 Git tree SHA 相同，因此包内容与合并后的 #18 分支一致。它是供用户试用的测试构建，不是正式发布。
3. **当前主要阻塞仍是 PR #18 的 Extension Host Reload 恢复问题**。必须独立设计和修复，不能绕过、不能把旧的假 PASS 当成通过，也不能因 GitHub 显示 mergeable 就认定功能验收完成。
4. PR #18 修复后，对 #18 及其上游 stacked base 重新检查分支祖先、base/head、CI、真实 GUI 和整合策略；不得默认自动合并或自动转 Ready。
5. 整条链的实际整合条件明确后，重新检查最新 main、真实源码结构和 DSH 上游 API。
6. 对照本文和实际实现，更新总体架构、TypeScript 基线、协议设计及 ADR。
7. 再冻结详细架构、创建少量实施 Issues，并启动有行为等价测试保护的增量 TypeScript 迁移。
8. 随后推进 IDE Bridge 和 CA 模式能力；Remote / Web / WSL 放在后续阶段。

### 8.2 PR #21 整改收尾记录（2026-12-09，已核验）

**范围结论：所有已列 P2 / P3 整改项均完成；PR #21 已合并到 PR #18 的功能分支，未合并到 main。**

| 项目 | 最终状态 |
|---|---|
| PR | [#21](https://github.com/odango-chan/dsh-skill-studio/pull/21) |
| 最终 Head | `93e31b796c57d6634bc6cf42153e4d2d3df500c5` |
| Base | `feat/vscode-ui-round` @ `ce41386c127ee5a307c9767b01764247dfed4ecd` |
| GitHub 状态 | CLOSED / MERGED；merge commit `c14634dbff54535b82ab3ba5e7ece44fdaa3f6a6`；目标为 #18 功能分支 |
| 自动化 | [verify run 48215928686](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48215928686) completed / success，headSha 与最终 Head 一致 |
| 行为测试 | 124/124 unit；Web 10 passing；Desktop 8 passing；VSIX 32 files |
| GUI 证据 | 本轮 54/54 + 保留证据 8/8 = 62/62；P3-02 nonce 步骤 13/13 |
| 合并结果 | [PR #21 merged](https://github.com/odango-chan/dsh-skill-studio/pull/21)；merge commit `c14634dbff54535b82ab3ba5e7ece44fdaa3f6a6`；合并后 #18 head 已更新为该提交 |
| 测试包 | [Actions run 48215928686](https://github.com/odango-chan/dsh-skill-studio/actions/runs/48215928686) artifact `skill-studio-vscode-vsix`（artifact ID `16243312122`）；内部 VSIX `skill-studio-0.4.0.vsix`，117,354 bytes，SHA-256 `5ba9cbb108d6739ceabd42891e4b396b21b12b93cbe26c5b22b941985e6e453b`；外层 artifact ZIP SHA-256 `020ac191a515d7551069f3877d269a8d9fe8a88e6ac9ef6129081b8266517ea1` |
| GitHub 治理 | 转 Ready 后以 merge commit 合入 #18 功能分支；未提交 APPROVE、未 Resolve 旧 Thread、未打 Tag、未合入 main |

#### P3-02：parent origin 信任边界

最终方案以浏览器维护的 `location.ancestorOrigins[0]` 作为预期父窗口 origin，不再把发送方自述的 `payload.parentOrigin` 当作信任锚点：

1. 必须来自真实父窗口（`event.source === window.parent`，且不是顶层窗口自投）。
2. `event.origin` 必须匹配浏览器提供的祖先 origin。
3. `payload.parentOrigin` 必须存在、非空并与祖先 origin 一致；它只是声明，不是信任来源。
4. `ancestorOrigins` 不存在、读取失败、为空或 opaque `"null"` 时，以 `origin-unverifiable` fail-closed，不回退信任声明。
5. 然后校验 nonce；managed 模式没有 nonce 时整体 fail-closed。
6. apply / clear 共用同一 envelope 验证；拒绝不推进 revision、不安装或撤销 Token 层、不调用 disposer、不修改 presenter 属性。

该方案依赖 Chromium 的 `ancestorOrigins` 能力；当前受管 Webview / iframe 场景已验证，其他宿主缺少该 API 时会安全拒绝，而不是降级为不安全信任。详细实现见 PR #21 的 [P3-02 代码复核](https://github.com/odango-chan/dsh-skill-studio/pull/21#issuecomment-7538482411)。

#### 独立复核范围与证据口径

- [独立代码/安全复核](https://github.com/odango-chan/dsh-skill-studio/pull/21#issuecomment-7538482411)：PASS，复核代码 Head `2a60f856ad1a68d6f709efe5914f61828666524d`。复核者没有重新运行真实 VS Code GUI，而是检查已存 GUI 证据与 harness，并另做 11/11 个独立行为探针；这一限制必须保留，不得表述为“复核者亲自重跑 GUI”。
- [独立整合复核](https://github.com/odango-chan/dsh-skill-studio/pull/21#issuecomment-7538525388)：PASS，复核 PR 描述、CI、GUI JSON、VSIX 与治理数据的一致性；代码语义复核由上一条评论承担。
- 两条独立复核均针对 `2a60f85`。最终 `93e31b7` 是 docs-only 的证据口径修订，无行为代码变化；最终 Head 已由 CI run `48215928686` 重新验证成功。
- [最终 PR 描述](https://github.com/odango-chan/dsh-skill-studio/pull/21) 已刷新到最终 Head 和最新 CI / GUI / VSIX 数字；P3-03 PASS。
- 审批卡片仍为 N/A：本次 read 场景没有触发审批，不宣称审批 UI 已验收。

### 8.3 PR #18 Extension Host Restart 恢复（2026-12-09 修复，待独立复核）

[PR #18](https://github.com/odango-chan/dsh-skill-studio/pull/18) 仍为 OPEN / Draft，Head `feat/vscode-ui-round` @ `1d8bfb4925605c0aa50a54b7325e98741b33d2f9`（代码修复提交 `8363cca`，其后为 docs-only 证据），Base `feat-unified-studio-suite` @ `66508db3fb66593b434ced0b548d8d4f9da83123`。

修复结论（commit `bac5d49`）：
- 真实进程树：`Extension Host → cmd.exe (dsh.cmd wrapper) → DeepSeek Harness.exe (listener)`。旧记录保存 wrapper PID；wrapper 消失后活服务被误判 `process-gone`，随后启动新实例并 orphan 旧服务。
- 新记录保存监听 socket owner（service PID + creation time + executable + 唯一实例目录 command line）；wrapper 仅作清理元数据。
- 恢复以 launch token 为服务证明；token 传输失败/明确拒绝、外部 listener、PID 复用都 `unverified`，拒绝新建第二实例且不杀活服务；显式 `Stop DSH` 仍可清理。
- 先恢复后 stale reaping；激活即 adoption 并与 connect/dispose 串行化；adapter port 记住并重试，保证 DSH localStorage 当前 Session 指针跨重启稳定。
- 真实 GUI：只杀 wrapper 后连续两次 `Developer: Restart Extension Host`，同一实例 `3ede3aa8adc5efdf42fbedda`、同一 service PID `31500`、同一 Session `session-703e50ad-97d1-42e3-92e0-a1c341a938c1`，对话 `BLUE_42` 保留，仅 1 个 running 记录/1 个服务；`Stop` 清理后重开新实例。
- 第二轮独立复核又发现并修复：dead service（GONE + 端口 none/foreign）因 token 传输失败被误判 `unverified`，导致不能正常新建；foreign-port 记录无法被 Stop 清理；Reconnect 复用已退出的缓存 hostInfo；无 secret 路径忽略 stop 结果；startOwnHost 失败未停止已 spawn 服务。修复提交 `1b65718` / `8363cca`。
- 自动化：14/14 transport、107/107 appearance、10/10 tool-evidence、6/6 真实 Windows 进程树；Actions run `48244648155`（final head `1d8bfb4`）的 `verify` 与 `windows-process` 均 PASS。
- 证据：[docs/evidence/vscode-lifecycle/](https://github.com/odango-chan/dsh-skill-studio/tree/feat/vscode-ui-round/docs/evidence/vscode-lifecycle)；设计：[docs/design/04-dsh-instance-lifecycle.md](https://github.com/odango-chan/dsh-skill-studio/blob/feat/vscode-ui-round/docs/design/04-dsh-instance-lifecycle.md)。

已知剩余限制（不隐瞒）：
- 窗口直接关闭时 detached reaper 可能随 VS Code job 结束；目前只做单测/reaper 脚本复核，未等待 120 s GUI 计时。显式 `Stop DSH` 已真实验证。
- 全新隔离 profile 的 DSH “Select Workspace Directory” 目录选择器在本机返回 HTTP 502，final7 的完整 Session GUI 复跑受测试环境限制；同一生命周期实现的完整 Session 证据来自 final4 候选构建，final7 以真实 GUI 身份恢复（wrapper gone + Restart Extension Host、同实例/PID、restored/adopted 事件）、`killRestart`、`stopRestored` 和全部自动化测试补充。
- 两窗口“关闭一个只清理自己的实例”清理断言仍为 PARTIAL（隔离 PASS）。
- 本检查点不宣称 PR #18 已 Ready、已合并或 0.4.0 已发布；独立复核完成前不得转 Ready。

### 8.4 当前分支快照（2026-12-09 13:40 UTC+8，后续需刷新）

| 对象 | 状态 | 分支 / Head | Base |
|---|---|---|---|
| main | 当前默认分支 | `b352080c44defda1576108cd7a5a3fcf7dc0571f` | — |
| PR #18 | OPEN / Draft；两轮复核修复已提交，待整合复核最终确认 | `feat/vscode-ui-round` @ `1d8bfb4925605c0aa50a54b7325e98741b33d2f9` | `feat-unified-studio-suite` @ `66508db3fb66593b434ced0b548d8d4f9da83123` |
| PR #21 | CLOSED / MERGED；P2/P3 整改已进入 #18 分支 | `feat/theme-remediation` @ `93e31b796c57d6634bc6cf42153e4d2d3df500c5` | `feat/vscode-ui-round` @ `ce41386c127ee5a307c9767b01764247dfed4ecd` |
| PR #22 | OPEN / Draft；本检查点 | `docs/architecture-checkpoint-2026-12-09` @ `0c972ee` | `main` @ `b352080` |

**注意：** PR #21 已合入 #18 的功能分支，但 #18 仍未合入 main；PR #22 只记录检查点，不改变实现。0.4.0 仍未正式发布。

## 9. 本文的更新规则

每次重要架构讨论结束后，更新本文，而不是另建一份互相竞争的“总架构”记录。

更新时区分：
- 已确认决策；
- 目标 / 待验证；
- 暂缓事项；
- 已实施并有证据的内容；
- 变更了哪条旧决策及其原因。

实现状态必须引用准确的 PR、Commit、CI 或 GUI 证据。设计完成不等于实现完成，单元测试通过不等于真实 GUI 验收。

**下一次强制复核触发点：PR #18 Extension Host Reload 恢复问题修复并完成独立代码复核与整合复核之后。** 届时重新检查 #18 当前 head、上游 stacked base、最新 main 和 DSH 上游，不直接把本草案当成最终冻结版本。

## 10. 修订记录

| 日期 | 版本 | 修改 |
|---|---|---|
| 2026-12-09 | 0.1.0 | 建立跨会话架构决策检查点；统一 SKILL Studio、DSH、CA 模式、TypeScript、Workspace、IDE Bridge 与 ca-agent-next 的职责和后续顺序。 |
| 2026-12-09 | 0.1.1 | 刷新 PR #21 整改状态：P2/P3 范围全部完成，记录 P3-02 浏览器祖先 origin 信任边界、独立复核的准确范围、最终 Head 与 CI；将 PR #18 Reload 恢复列为当前主要阻塞。 |
| 2026-12-09 | 0.1.2 | 记录 PR #21 已合并到 PR #18 功能分支（merge commit `c14634d`）、#18 head 更新、CI VSIX 测试包的来源与 SHA-256；确认 PR #18 Reload 仍未解决且 main 未变。 |
| 2026-12-09 | 0.1.3 | 记录 PR #18 Extension Host Restart 恢复的修复 head `bac5d49`、真实进程树/服务身份/失败关闭设计、GUI 与 CI 证据；移除“Reload blocker 未解决”旧结论，补充窗口关闭 reaper 与 DSH onboarding 的已知限制；PR #18 仍需独立复核后才能建议 Ready。 |
| 2026-12-09 | 0.1.4 | 第二轮复核修复 `1b65718`：dead service→gone、foreign-port 清理、hostInfo 清理、无 secret/startOwnHost 失败关闭；CI `48244648155` PASS；final7 真实 GUI 身份恢复 + killRestart + stopRestored；更新 head/证据口径。 |
| 2026-12-09 | 0.1.5 | 第二轮整合复核最终结论：无 BLOCKER/MAJOR，建议 Ready-for-review；补充 Stop foreign cleanup 与 hostInfo 健康检查修复 `8363cca`、final7 VSIX SHA-256、final head `1d8bfb4` 与 CI `48244648155`；PR #18 仍保持 Draft，由用户决定是否转 Ready。 |
