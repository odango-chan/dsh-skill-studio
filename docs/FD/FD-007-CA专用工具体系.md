# FD-007：CA 专用工具体系

> 版本：0.1.1 · 状态：DRAFT · 日期：2026-12-03  
> 上游：IR-008、IR-001、IR-005 · 关联：SR-010、SR-005、SR-006

## 1. 目标

给 CA Agent 提供可靠的 Skill / Schema / Capability 检索和验证工具，使它能依据真实契约生成 Skill，而不是凭模型记忆猜接口。工具体系必须建立在 DSH 原生工具上，不重复建设文件系统、终端、权限和 Agent 工具循环。

## 2. 两层工具边界

### 2.1 直接复用 DSH 原生工具

| DSH 工具能力 | CA 用途 | Studio 不做 |
|---|---|---|
| Workspace / Skill discovery | 找到当前项目和已安装 Skill | 第二套 Skill 文件发现服务 |
| File read / write | 读取和修改 SKILL.md、Python、references、tests | 自有文件传输、Patch 和审批 |
| Terminal / command execution | 在用户批准后运行项目标准检查 | 自建通用 shell 服务 |
| Skill tools | 使用已安装 Skill 的说明和能力 | 复制 Skill loader |
| Permission / Approval | 管理 DSH 原生工具的写入与命令授权 | 第二套权限界面 |
| Session / Chat / Tool results | 显示上下文和实际结果 | 第二个 Agent Loop |

### 2.2 CA 语义工具（需要设计和实现）

| 工具 | 用途 | 输入核心 | 输出核心 |
|---|---|---|---|
| knowledge.search | 按主题检索规范和领域知识 | query、category、version constraints | 来源、版本、摘要、引用 |
| skill.search | 查找当前 Workspace / 可用目录中的 Skill | semantic query、scope | Skill ID、路径、描述、相似点 |
| skill.inspect | 读取 Skill 的完整相关文件和元数据 | Skill ID、文件选择 | 文件内容、版本和关联资源 |
| schema.lookup | 查找现有 Schema / OpenAPI / Codec contract | 标识、版本、operation | 原始引用、版本、结构和依赖 |
| capability.lookup | 查询标准 / 扩展 Capability 及状态 | 稳定标识、Owner、Provider | Capability、Callable、实现和暴露状态 |
| contract.inspect | 检查目标 Runtime / Host 的输入输出和绑定要求 | Runtime version、Skill contract | 已支持契约及不支持项 |
| skill.validate | 校验 Skill 元数据、结构、引用和必需语义 | Skill path、version snapshot | 错误、警告、来源 |
| procedure.inspect | 检查 Python 入口和 Runtime API 使用 | source path、Runtime version | 结构、依赖、已识别问题 |
| test.run | 用户批准后运行 Skill-local tests | 固定命令、工作目录、文件快照 | 退出码、输出、版本摘要 |
| runtime.verify | 通过正式 Host / Runtime 入口执行验证 | Skill ID、输入、授权上下文 | 真实 Run、Outcome、Trace 和证据引用 |

工具名为逻辑能力名称，不代表本轮已经实现或存在对应 API。只有当现有 DSH 工具或上游 Registry 无法直接提供时，才新增 CA 工具。

## 3. 工具契约要求

每个 CA 工具在实现前需定义：

- 稳定名称、版本、用途和维护方。
- 输入 Schema、输出 Schema 和字段含义。
- 只读 / 写入 / 执行副作用分类。
- 所需 DSH 权限和审批方式。
- 权威数据来源及版本。
- 失败类型、超时和部分结果语义。
- 是否幂等、是否有外部副作用。
- 返回来源引用和可复核证据。
- 对不可用、未实现和未知状态的明确表示。

工具输出应便于 Agent 使用，但不能用“自然语言总结”替代必要的机器字段。Schema 尽量引用已有定义，不复制已有 API 契约。

## 4. 检索工具的结果要求

知识、Skill、Schema 和 Capability 检索至少应返回：
- stable identifier；
- title / description；
- source URI / repository；
- source version / commit / package version；
- owner / authority；
- status；
- applicability；
- digest（适用时）；
- 引用位置或可复核内容。

Capability 查询必须区分：
1. 标准定义存在；
2. Provider / OpenAMSM 实际实现；
3. 当前 Host 已绑定；
4. 当前 Agent / Skill 可调用。

任何一个状态缺失都不能推导出下一状态。

## 5. 写入与执行工具安全

- 文件修改由 DSH 原生文件工具完成。
- 工具不能绕过 DSH 权限审批或扩大 Workspace 写入根。
- 检查与测试由用户明确触发，或在 DSH 明确授权的任务范围内执行。
- 不接受任意自由 shell 字符串作为 CA 工具接口；使用受控命令、工作目录和参数。
- 代码执行的授权和 OS 级隔离是两个不同问题；当前 Runtime 没有 OS 沙箱。
- 未绑定的 Capability、NOT_IMPLEMENTED Schema / Operation 或未知 Provider 状态不得执行。
- 工具返回的错误、UNKNOWN 和 NOT_AVAILABLE 必须原样保留语义。

## 6. 实现优先级

1. 先复用 DSH 原生文件、Skill、Terminal 和 Permission tools。
2. 第一批 CA 专用工具优先做 knowledge.search、skill.search、schema.lookup、capability.lookup。
3. 第二批做 skill.validate、procedure.inspect。
4. 第三批在正式 Runtime / Host API 可用后做 test.run 和 runtime.verify 的 Studio 集成。
5. 不要先实现一个覆盖所有目录和系统的通用工具框架。

## 7. 验收场景

- CA 能检索当前 Workspace 的 Skill 并复用已有实现。
- SBI Schema 查询返回正确版本和原始来源。
- NAS / NGAP 查询定位 Codec contract。
- Capability 查询区分标准存在、已实现和可调用。
- 只读检索无写入或执行副作用。文件写入由 DSH 授权，正式 Runtime 验证另走 SR-006 的 Host 执行入口和门禁。
- 工具不可用或来源冲突时返回明确状态，不由模型补造结果。
- 不重复建设 DSH 已有文件、终端、会话和审批能力。

## 8. 关联

FD-005 公共知识；FD-006 Prompt；FD-008 验证修复。

## 9. 修订记录

| 日期 | 版本 | 修改 | 原因 | 关联 |
|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | 建立 CA 语义工具目录、契约、安全和实现优先级 | 让生成行为基于真实数据和权威契约 | IR-008；SR-010 |
| 2026-12-03 | 0.1.1 | 对齐工具权限与 Runtime 验证门禁 | 保留 SR-005 / SR-006 的职责边界 | PR #6 |
