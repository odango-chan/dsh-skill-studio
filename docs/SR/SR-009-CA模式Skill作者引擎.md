# SR-009：CA 模式 Skill 作者引擎

> 版本：0.1.3 · 状态：DRAFT · 创建日期：2026-12-03  
> 上游 IR：IR-008 · 设计依据：F04  
> 关联 SR：SR-002、SR-005、SR-006、SR-008  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)。

## 目标

用户只需提供少量自然语言提示，CA 模式即可利用当前 Workspace、既有 Skill、公共知识和可用工具，生成符合规范的 SKILL.md；在用户需要时进一步生成、验证和维护确定性 Python Procedure。作者流程应快速、低负担、可复用，并且不伪造未知信息或验证状态。

## 范围

- 理解用户创建、解释、修改、优化、验证或固化 Skill 的目标。
- 发现当前 Workspace、已有 Skill、项目约定、测试和依赖。
- 判断复用、修改或新建，避免重复创建相同能力。
- 形成轻量内部作者任务摘要；不引入用户必须填写的 Capability Plan、复杂决策模型或新的 DSL。
- 根据权威知识和 Schema 生成或优化 SKILL.md。
- 区分动态执行与确定性执行。
- 动态执行：根据 SKILL.md 和本次请求生成本次调用的临时 Python；默认不覆盖持久 Procedure。
- 确定性执行：直接调用已存在且满足验证要求的持久 Procedure，不在每次调用时重新生成。
- 按独立作者操作将动态实现晋级为持久 Procedure，生成或补齐测试并重新验证。
- 根据实际 LSP、静态检查、pytest、Runtime 结果进行有限修复。
- 报告实际修改、执行模式、证据和未验证项。

## 非目标

- 不实现第二套 Agent Loop、Agent Runtime、Session 或 Chat。
- 不复制 DSH 文件、Terminal、Skill、权限、审批和工具调用能力。
- 不实现自有 Compiler、YAML→Python 编译器、Python AST frontend 或静态 Graph IR。
- 不重新定义 CA Runtime、Host、Resolver、Capability、Owner / Provider 或 Codec 契约。
- 不将 DSH 文件权限审批等同于 Python 沙箱。
- 不在没有 OS 级隔离时向公共多租户或不可信 Skill 开放自动 Python 执行。
- 不强制每个 Skill 创建 when.py、contract.py、procedure.py、tests 或空目录。

## 功能要求

1. 以自然语言开始，不强制用户先填写多字段表单。
2. 先读取当前上下文和检索已有 Skill；能复用时优先复用。
3. 只有影响目标、外部副作用、Capability 选择、授权或成功判定的关键未知项才询问用户。
4. SKILL.md 必须包含目标、适用范围、输入输出、约束、副作用、失败行为和必要引用；具体结构遵循当前上游规范。
5. Schema、Capability、Callable 和 Provider 状态必须来自权威来源。
6. 动态生成的 Python 是本次调用的临时产物，除非用户明确执行持久化晋级。
7. 确定性调用必须直接使用已验证的持久 Procedure。
8. Procedure 晋级必须同步检查 SKILL.md、输入输出、Capability、测试和 Runtime 语义。
9. 生成、检查、测试、动态运行和 Runtime 验证使用不同状态，不得混淆。
10. 文件写入和执行授权复用 DSH 原生工具和审批。
11. 上游 Runtime / Resolver 不支持的能力必须标记 BLOCKED / NOT_AVAILABLE，不允许 Studio 自行实现一套假接口。
12. 每次交付提供修改文件、知识来源、实际检查、验证状态和未完成项。

## 验收条件

- **AC-009-01：少量提示词启动。** 用户仅用简短自然语言描述目标即可启动作者流程；不强制填写复杂计划或 Capability Plan。
- **AC-009-02：上下文与复用。** CA 能发现当前 Workspace、项目约定和已有 Skill，并在复用、修改、新建之间给出有依据的选择。
- **AC-009-03：必要澄清。** 可由可靠上下文补齐的信息不重复询问；关键未知项一次只提出一个最重要的问题。
- **AC-009-04：SKILL.md 生成。** 生成的 SKILL.md 满足当前 DSH / CA frontmatter 和内容规范；引用的 Schema、Capability 和示例可追溯；未知项明确标记。
- **AC-009-05：动态执行。** 仅有 SKILL.md 的 Skill 能按目标设计为本次调用生成临时 Python；临时代码默认不覆盖持久 Procedure，并与本次输入、知识来源、授权和执行证据关联。正式动态执行 API 或所需隔离缺失时，动态执行为 BLOCKED。当前基线即处于该状态。
- **AC-009-06：确定性执行。** 对已验证的持久 Procedure，调用路径直接执行现有实现，不在每次调用时重新生成 Python；源码或契约变化后按规则重新验证。
- **AC-009-07：Procedure 晋级。** 用户单独发起晋级后，CA 生成 Procedure 候选和必要测试，完成审查和验证，并在用户明确批准后持久写入。以实际写入版本的验证证据判定确定性就绪。
- **AC-009-08：验证闭环。** CA 能根据实际工具结果进行有界修复；未运行的测试或 Runtime 检查保持 NOT_RUN。
- **AC-009-09：语义一致。** SKILL.md 与 Procedure 的输入、输出、前置条件、Operation、Observation、Postcondition、副作用和失败行为一致；未知事实不被猜测。
- **AC-009-10：安全和审批。** 文件写入、命令执行和 Python 运行均经过 DSH 原生授权；不宣称未存在的 OS 沙箱。
- **AC-009-11：交付报告。** 用户能区分 SKILL.md 已生成、动态代码本次运行、Procedure 已测试和 Runtime 已验证等不同结果。
- **AC-009-12：可用状态。** 用户能按 [F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md) 区分 AUTHORING_READY、DYNAMIC_EXECUTION_READY 和 DETERMINISTIC_READY，并看到各自的证据或阻塞。
- AC-009-13：按 F04 的 MAS 案例，在普通 Preset 的干净会话换模型，从随包资料和固定契约生成候选；用独立案例检查业务结果并记录缺失绑定。

- AC-009-14：以 Bundle 身份核对作者 Skill 的来源、版本与实际正文；项目同名时仍加载正确来源，包缺失时停止并提示。

## 依赖

- SR-001：DSH Plugin / Host / Client / Agent Preset。
- SR-002：Workspace、Source Editor、文件版本和冲突保护。
- SR-005：DSH 原生 Agent、工具、权限和文件修改反馈。
- SR-006：静态检查、pytest、Runtime 调用和证据。
- SR-008：Package 模板、导入导出和示例。
- ca-runtime-next：Procedure 执行 API、HostPort 和版本化运行契约。
- 中央 CA Skill 规范：Skill 元数据、when、Contract、Procedure / Node / Check 语法。

## 当前阻塞与风险

1. Runtime README / ADR 与当前随包 ca-skill-author 对 @check 是否必需存在冲突。
2. Runtime README 对 contract.py / SkillContract 的要求与随包作者 Skill 的按需描述不完全一致。
3. when.py 由外部 Host / Resolver 消费；当前 Runtime 不负责选择 Skill。
4. 当前 Runtime prototype 没有正式 CLI、Resolver、生产 Host/Provider 集成或 OS 级沙箱。
5. 当前随包 ca-skill-author 把“动态”描述为生成或优化持久 procedure.py，与本 SR 定义的“本次调用临时生成”不一致；实现前必须修订作者 Prompt 和验收样例。

以上是设计阻塞，不代表 SR 已实现。

## 证据

设计 PR：[PR #6](https://github.com/odango-chan/dsh-skill-studio/pull/6)。设计依据：F04；实现 Issue / PR / Commit 未创建；全部 AC 为 NOT_RUN；SR 状态保持 DRAFT。

## 修订记录

| 日期 | 版本 | 修改 | 原因 | 关联 |
|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | 建立 CA 模式 Skill 作者引擎需求和验收条件 | 将少量提示词生成可用 Skill 定义为核心产品能力 | IR-008；FD-001～FD-009 |
| 2026-12-03 | 0.1.1 | 明确动态阻塞、晋级审批和就绪判据 | 对齐 FD-004、FD-008 和 SR-006 | PR #6 |
| 2026-12-03 | 0.1.2 | 补充资料移交验收条件 | 支持跨模型交付和资料导入 | IR-008、SR-008～010 |
| 2026-12-03 | 0.1.3 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
