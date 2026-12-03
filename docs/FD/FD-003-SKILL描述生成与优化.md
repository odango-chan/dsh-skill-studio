# FD-003：SKILL 描述生成与优化

> 版本：0.1.2 · 状态：DRAFT · 日期：2026-12-03  
> 上游：IR-008、IR-002、IR-007 · 关联：SR-009、SR-002、SR-008

## F04.03 生成可移交的业务 Skill

业务人员先审 SKILL.md 中的适用范围、关键顺序、成功判据与未知结果处理。在每条依赖业务细节的步骤旁链接包内 references/。将实际采用的项目说明整理成随包 Markdown，记录来源、版本和适用 profile。项目绝对路径或原会话不能充当业务资料入口。对机器契约记录相对入口、原始来源和固定版本，使用 F04.02 的依赖检查。

MAS 走查以 [已登记的建立流程](https://github.com/odango-chan/ca-skills/blob/8f5679afe4bc434333ec6e028f7bf7f06b199c1b/skills/establish-pdu-session-mas/SKILL.md) 为基线。引用资料须能说明为什么先建策略关联、分配地址后用同一关联更新，以及为何仅收到 NAMF 回执仍须等待 SMF 采纳 RAN 结果。用另一个 Workspace 打开导出包，逐项从正文找到依据并复核导入的 Schema。

## 1. 目标

从简短自然语言提示和可验证的上下文生成一份完整、清晰、可被目标 Agent 使用的 SKILL.md。SKILL.md 是 Skill 的主要语义说明和作者入口；不能要求用户先写 Python，也不能将它变成新的复杂 YAML DSL。

## 2. 文件与元数据边界

- 使用目标 DSH Skill 发现机制识别的 Markdown Skill 文件。
- 必须遵循当前上游要求的 frontmatter 字段；当前 DSH / CA 基线使用 name 和 description。name 是稳定、唯一的 Skill ID。
- 不自行增加未经上游确认的 frontmatter 字段。
- Skill 的执行模式可在作者摘要和验证证据中表达；是否写入正式 frontmatter 字段，待中央规范决定。
- 长篇协议背景、Schema 和示例放在明确引用的 references 或权威知识源，不将整份上游规范复制进 SKILL.md。

## 3. SKILL.md 内容设计

建议正文至少覆盖以下语义。具体标题可以按 Skill 简化，不要求每个 Skill 使用固定模板或机械填充空段落。

| 内容 | 需要说明 | 质量要求 |
|---|---|---|
| Purpose | Skill 要完成什么 | 目标可理解、边界明确 |
| Applicability | 何时使用、何时不使用 | 与选择条件一致；when 若存在由外部 Resolver 负责 |
| Inputs | 必需输入、可选输入、来源和约束 | 不虚构字段；指向权威 Schema |
| Outputs | 预期结果和可观察产物 | 区分模型说明与实际执行结果 |
| Workflow | 核心步骤和顺序 | 说明必要阶段，不复制 Python 控制流 |
| Preconditions | 开始前必须成立的条件 | 与真实检查和 Host 事实一致 |
| Operations | 允许执行的操作及其 Capability / Tool 依赖 | 引用权威契约，不自行定义重复 Capability |
| Observations | 如何取得事实 | 区分读取事实和判断结果 |
| Postconditions | 如何判断目标已达成 | 可验证；UNKNOWN 不得视为 PASS |
| Side effects | 写入、网络、资源变更等副作用 | 明确目标、授权和幂等/重试约束 |
| Failure handling | 失败、超时、未知结果和恢复要求 | 不掩盖副作用未知状态 |
| Constraints | 权限、信任、版本和安全约束 | 不承诺未提供的沙箱或能力 |
| Examples | 最小输入和预期行为 | 来源可靠，避免把伪数据当真实接口 |
| References | 规范、Schema、示例和相关 Skill | 带来源、版本和适用范围 |

## 4. 生成流程

1. 读取当前 Workspace 和项目规范。
2. 搜索可复用 Skill 和可信示例。
3. 检索本 Skill 真正需要的 Schema、Capability 和领域知识。
4. 根据 FD-002 的作者任务摘要形成内容提纲。
5. 先生成目标、适用范围、输入输出、约束和失败行为，再补流程及示例。
6. 对每项外部操作绑定可核验的 Capability / Tool 来源。
7. 检查描述是否与目标执行模式匹配。
8. 写入前比较目标文件版本；若文件已存在，明确更新范围并遵循 DSH 审批。
9. 使用结构检查和语义审查，不把 Markdown 能渲染等同于 Skill 合格。

## 5. 优化已有 SKILL.md

- 保留已验证的行为、名称、外部接口和用户注释。
- 先指出语义缺口和冲突，再进行最小修改。
- 若 Procedure 与描述不一致，先识别哪个是权威目标；不能为了让文档看起来一致而掩盖代码缺陷。
- 对影响输入输出、副作用或成功条件的变更，必须同步检查 Procedure、测试和引用 Schema。
- 不自动删除用户文件、历史示例或 references。

## 6. 动态与确定性模式的描述要求

SKILL.md 应准确描述 Skill 目标、约束和允许的行为，不应将临时生成代码误称为持久确定性实现。

- 动态执行：本次调用由 SKILL.md 和请求生成临时 Python；不得暗示已有持久 Procedure。
- 确定性执行：引用当前包内的持久 Procedure 入口，并明确它的输入、输出、副作用和失败语义。
- 若同一个 Skill 同时支持两种路径，必须明确选择规则和降级条件；在 Runtime / Host 契约未支持前，不自行创造模式字段或双路由 DSL。

## 7. 生成质量检查

- name 有效且在安装范围内唯一。
- description 能说明用途，不只是复述名称。
- 目标、适用范围、输入、输出和成功条件互相一致。
- 必要的前置条件、操作、副作用和失败行为已说明。
- Capability / Schema / Tool 引用可解析且版本明确。
- 不含臆造的 API、参数、状态或协议流程。
- 示例与实际契约一致，并明确示例是否为 Mock。
- 语言简洁，避免把无关背景塞入主 Skill 指令。
- 长篇知识通过引用按需加载。

## 8. 验收场景

- 少量提示词能生成包含必要语义的 SKILL.md 草稿。
- 用户只需要 Markdown Skill 时，不强制创建 procedure.py、contract.py 或空目录。
- 输入、输出和副作用能追溯到 Schema / Capability / 项目上下文。
- 找不到权威契约时，明确标记未知，不编造。
- 优化已有 Skill 时保留无关文件和已验证行为。
- SKILL.md 的生成质量与 Procedure 是否通过 Runtime 验证分别报告。

## 9. 关联

FD-002 需求理解；FD-004 Python Procedure；FD-005 公共知识；FD-009 语言和格式。

## 10. 修订记录

| 日期 | 版本 | 修改 | 原因 | 关联 |
|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | 建立 SKILL.md 生成、优化和规范检查设计 | 将 Markdown 定义为作者入口而非临时聊天产物 | IR-008；SR-009 |
| 2026-12-03 | 0.1.1 | 补齐 Package 上游追踪 | 对齐 FD 总索引 | PR #6 |
| 2026-12-03 | 0.1.2 | 定义 MAS 业务资料随包交付 | 支持跨模型交付和资料导入 | IR-008、SR-008～010 |
