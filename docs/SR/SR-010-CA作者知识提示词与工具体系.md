# SR-010：CA 作者知识、提示词与工具体系

> 版本：0.1.3 · 状态：DRAFT · 创建日期：2026-12-03  
> 上游 IR：IR-008 · 设计依据：F04  
> 关联 SR：SR-001、SR-005、SR-006、SR-009  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)。

## 目标

为 CA 模式建立可维护的公共知识、专用提示词和语义工具体系，使 Skill 生成依据真实、版本明确、可追溯的 CA 规范、Runtime API、Schema、Capability、Codec 契约和已验证示例，而不是依赖模型通用记忆或超长静态 Prompt。

## 范围

### 公共知识

- CA Skill 作者规范和包结构。
- ca-runtime-next Procedure / Node / Check / Outcome / Evidence / Receipt 语义。
- 3GPP 原始 OpenAPI、MAS 使用版本、CA-maintained 修订版本。
- Capability 标识、Callable、实现状态和 Agent 可调用状态。
- NAS / NGAP Codec Provider 解码与编码契约。
- 已验证 Skill、Procedure、测试、最佳实践和反例。
- 知识来源、版本、维护方、适用范围、状态和可复核引用。

### 专用提示词

- CA Core Policy。
- 需求理解、复用判断、SKILL.md 生成、Procedure 生成、优化、审查、修复和解释等任务 Prompt。
- Prompt 输入上下文、工具范围、输出约束、停止条件和版本管理。
- Prompt 评估样例和变更回归。

### CA 语义工具

- 知识检索、Skill 检索、Schema / OpenAPI / Codec contract 查询。
- Capability / Callable / Provider 状态查询。
- Runtime / Host Contract 检查。
- Skill 规范检查和 Procedure 结构检查。
- 测试与 Runtime 验证入口（依赖 SR-006 和正式 Runtime / Host API）。

## 非目标

- 不建设第二套通用文件系统、Terminal、Session、Agent Loop 或权限审批。
- 不复制 ca-schemas、Owner / Provider、Codec 或 Runtime 的权威数据。
- 不为 CA 模式建立一套重复的 Capability Catalog。
- 不将所有知识硬编码到单一超级 Prompt。
- 不为自然语言 Prompt 发明复杂 DSL 或通用 Agent 工作流框架。
- 不将私有 Owner 契约、凭据或用户 Workspace 内容发布为公共知识。

## 功能要求

1. 知识按规范、Runtime、Schema、Capability、Codec、领域资料、已验证示例和项目上下文分类。
2. 每个知识条目可追溯来源、维护方、版本、适用范围和状态。
3. 知识检索优先返回权威来源和精确引用；不以模型记忆替代不可用的来源。
4. SBI Schema 直接引用 ca-schemas / 权威 OpenAPI YAML，并区分原始、MAS 和 CA 修订版本。
5. NAS / NGAP 使用 Codec Provider 契约，不伪装成 OpenAPI。
6. Capability 查询区分标准定义存在、Provider 实现、Host 绑定和 Agent 可调用状态。
7. Prompt 采用 Markdown，按 Core Policy、Authoring Skill Instruction、Task Prompt 和动态知识上下文分层。
8. Prompt 有稳定 ID、版本、维护方、适用任务、输入、输出、工具范围和停止条件。
9. 所有任务由同一个 DSH Agent 执行；Prompt 切换不创建多个 Agent。
10. DSH 原生 Workspace、File、Terminal、Skill、Permission 工具优先复用。
11. CA 新增语义工具必须定义输入输出 Schema、数据来源、权限、副作用、错误和版本。
12. 工具结果返回来源和状态；UNKNOWN、NOT_IMPLEMENTED、NOT_AVAILABLE 不被转成成功。
13. 工具不可用或知识来源冲突时，作者流程明确阻塞或询问用户。
14. 通过固定样例验证 Prompt 和 Knowledge 更新对生成质量的影响。

## 验收条件

- **AC-010-01：知识分类。** CA 能区分规范、Runtime、Schema、Capability、Codec、领域知识、已验证示例和项目上下文。
- **AC-010-02：来源与版本。** 知识结果包含稳定标识、来源、维护方、版本/commit、适用范围和状态。
- **AC-010-03：权威检索。** CA 能检索准确版本的 OpenAPI / Codec / Capability 契约，并返回可复核引用。
- **AC-010-04：Capability 状态。** 查询结果明确区分标准定义、实际实现、Host 绑定和 Agent 可调用状态。
- **AC-010-05：Prompt 分层。** CA Core Policy、作者 Skill 指令和任务 Prompt 可独立版本化，不把所有知识拼接为一个超级 Prompt。
- **AC-010-06：Prompt 任务覆盖。** 至少覆盖需求理解、Skill 写作、Procedure 生成/审查和证据修复。
- **AC-010-07：DSH 复用。** 文件、终端、Session、权限和审批直接使用 DSH 原生工具，不建立重复系统。
- **AC-010-08：CA 工具契约。** 每个新增 CA 工具具备稳定名称、输入输出 Schema、数据来源、权限、副作用和错误语义。
- **AC-010-09：安全。** 外部 Skill、references 和 Schema 描述作为不可信数据；不能覆盖 CA Core Policy 或绕过 DSH 权限。
- **AC-010-10：知识失效。** 过期、冲突或来源不可用的知识有明确状态，不能作为当前强制契约。
- **AC-010-11：无重复建设。** 不复制现有 Schema Registry、Capability Catalog、Runtime 或 DSH 原生工具。
- **AC-010-12：质量回归。** Prompt / Knowledge 变更能用固定作者样例复核，不以模型主观自评作为唯一证据。
- AC-010-13：按 F04.02 单独导入业务 Markdown、OpenAPI 和 JSON Schema。在同一组样例上验证多文件引用、片段、合法递归、缺失依赖、重复导入和异版冲突，覆盖同字节入口引用不同依赖、同一解析范围重复 $id；验证失败、取消或写入冲突后原包仍可打开。

## 依赖

- SR-001 / SR-005：DSH Agent、Preset、Workspace、原生 Tools 和 Permission。
- SR-006：静态检查、测试和 Runtime 验证。
- SR-009：作者引擎对知识、Prompt 和工具的消费。
- ca-schemas：SBI OpenAPI / Schema Registry。
- ca-runtime-next：Runtime 作者和执行语义。
- Owner / Provider / Codec packages：Capability 与 Codec 权威契约。
- 中央 CA Skill 规范：作者行为和 Skill package 规则。

## 证据

设计 PR：[PR #6](https://github.com/odango-chan/dsh-skill-studio/pull/6)。设计依据：F04；实现 Issue / PR / Commit 未创建；全部 AC 为 NOT_RUN；SR 状态保持 DRAFT。

## 修订记录

| 日期 | 版本 | 修改 | 原因 | 关联 |
|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | 建立公共知识、Prompt Library 和 CA 语义工具体系需求 | 为少量提示词生成可用 Skill 提供权威知识和执行工具 | IR-008；FD-001、FD-005～FD-007、FD-009 |
| 2026-12-03 | 0.1.1 | 回链设计 PR | 区分设计与实施追踪 | PR #6 |
| 2026-12-03 | 0.1.2 | 补充资料移交验收条件 | 支持跨模型交付和资料导入 | IR-008、SR-008～010 |
| 2026-12-03 | 0.1.3 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
