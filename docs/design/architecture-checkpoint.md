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

当本文与旧设计文档存在冲突时，不要机械地把旧文档当作当前决策，也不要未经审查直接批量改写旧文档。应在 PR #21、PR #18 收尾后，基于最新 main、分支关系和真实上游 API 做一次整体核对，再统一修订详细文档。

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

### 8.1 顺序（当前已对齐）

1. **先完成 PR #21** 的主题整改收尾；不把整体架构重构或 TypeScript 迁移塞入主题 PR。
2. **单独解决 PR #18** 的 Extension Host Reload 恢复问题；不得绕过或宣称已修复。
3. 两者收尾后，重新检查最新 main、PR/分支关系、真实源码结构和 DSH 上游 API。
4. 对照本文和实际实现，更新总体架构、TypeScript 基线、协议设计及 ADR。
5. 再冻结详细架构、创建少量实施 Issues，并启动有行为等价测试保护的增量 TypeScript 迁移。
6. 随后推进 IDE Bridge 和 CA 模式能力；Remote / Web / WSL 放在后续阶段。

### 8.2 仓库状态快照（2026-12-09，需后续刷新）

以下是本记录创建前查询到的状态，只用于说明当时的分支关系，不代表未来状态：

| 对象 | 状态 | 分支 / Head | Base |
|---|---|---|---|
| main | 当前默认分支 | b352080c44defda1576108cd7a5a3fcf7dc0571f | — |
| PR #18 | OPEN / Draft | feat/vscode-ui-round @ ce41386c127ee5a307c9767b01764247dfed4ecd | feat-unified-studio-suite @ 66508db3fb66593b434ced0b548d8d4f9da83123 |
| PR #21 | OPEN / Draft | feat/theme-remediation @ 5415fbb9e20b521956214cf7e7ad05608b424a68 | feat/vscode-ui-round @ ce41386c127ee5a307c9767b01764247dfed4ecd |

已知后续检查项：
- PR #21 的第二轮主题整改已有独立复核记录；parentOrigin 信任边界的 P3 收紧建议及 PR 描述刷新仍需按实际 Head 处理。
- PR #18 的 Extension Host Reload 恢复问题仍作为独立阻塞保留。
- 上述问题均不因本文创建而视为解决。

## 9. 本文的更新规则

每次重要架构讨论结束后，更新本文，而不是另建一份互相竞争的“总架构”记录。

更新时区分：
- 已确认决策；
- 目标 / 待验证；
- 暂缓事项；
- 已实施并有证据的内容；
- 变更了哪条旧决策及其原因。

实现状态必须引用准确的 PR、Commit、CI 或 GUI 证据。设计完成不等于实现完成，单元测试通过不等于真实 GUI 验收。

**下一次强制复核触发点：PR #21 主题整改收尾、PR #18 Reload 问题解决之后。** 届时重新检查仓库与上游，不直接把本草案当成最终冻结版本。

## 10. 修订记录

| 日期 | 版本 | 修改 |
|---|---|---|
| 2026-12-09 | 0.1.0 | 建立跨会话架构决策检查点；统一 SKILL Studio、DSH、CA 模式、TypeScript、Workspace、IDE Bridge 与 ca-agent-next 的职责和后续顺序。 |
