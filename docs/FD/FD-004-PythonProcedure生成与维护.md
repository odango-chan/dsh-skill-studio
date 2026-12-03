# FD-004：Python Procedure 生成与维护

> 版本：0.1.2 · 状态：DRAFT · 日期：2026-12-03  
> 上游：IR-008、IR-005 · 关联：SR-009、SR-006

## F04.04 从业务 Skill 生成 Python

用第二个模型在干净会话打开 F04.03 的包，仅提供 SKILL.md、references/ 及其中指明的固定依赖。由正式 Owner/Provider 契约绑定 Capability，按目标 Runtime 版本生成候选。保留实际使用的契约标识和版本，供审阅者从调用处核对。MAS 的源码映射可说明业务顺序；只有候选操作名时，交付已确定的业务说明并列出缺少的正式绑定，不能据此宣称 Python 可执行。生成和审阅本身不授予执行或持久写入权限。

## 1. 目标

根据已明确的 SKILL.md 语义、权威 Schema / Capability、目标 Runtime 契约和本次请求，生成或优化 Python Procedure。确定性代码必须简单、可读、可测试，并通过真实验证；不能把自然语言到 Python 的生成误做成 YAML 编译器。

## 2. 两种执行模式

### 2.1 动态执行

- 触发：Skill 没有可用的确定性 Procedure，或本次请求需要描述中允许但持久 Procedure 尚未覆盖的动态行为。
- 输入：SKILL.md、用户本次请求、已绑定的输入、当前上下文、检索到的规范和实际可用工具。
- 过程：生成本次调用的 Python 候选；检查其输入、Capability 引用、副作用、授权和失败路径；通过明确的执行门禁后运行。
- 生命周期：默认是本次调用的临时产物，不静默写入持久 scripts/procedure.py，也不把本次运行成功标为永久验证。
- 证据：记录生成代码版本/摘要、上下文来源、授权、工具和 Runtime 结果；运行结果只对本次代码和环境成立。
- 约束：当前动态执行为 BLOCKED。固定 ca-runtime-next 基线缺少正式动态执行 API 和所需隔离。启用前须由 Host / Runtime 提供受控执行入口、授权、隔离与证据契约。

### 2.2 确定性执行

- 触发：Skill 包中有持久 Procedure，且它与 SKILL.md 语义一致、依赖可解析、测试与 Runtime 验证状态满足调用要求。
- 过程：Host / Resolver 选择 Skill 并绑定 Invocation / Contract；Runtime 执行已绑定的 Procedure。
- 调用：不在每次请求时重新生成 Python。
- 失效：SKILL.md、Procedure、Contract、Capability 版本或依赖发生影响行为的变化时，相关验证证据必须失效或重新核验。
- 约束：Runtime 负责 Procedure 执行语义；Studio 不复制 Runtime，也不自行选择 Skill。

### 2.3 从动态实现晋级为确定性 Procedure

这是由用户单独发起的作者工作流。验证使用候选快照，持久写入须经独立批准，原动态调用的执行授权不延伸到晋级。

1. 从临时生成记录和真实执行结果定位可复用行为。
2. 依据完整 SKILL.md 重新生成持久 Procedure，而不是简单复制任意临时脚本。
3. 明确稳定输入、输出、前置条件、Operation、Observation、Postcondition、副作用和失败语义。
4. 引用正式 Capability 和 Schema，不把一次调用的临时参数固化成隐式全局状态。
5. 生成或补齐 pytest 测试及 fixtures。
6. 运行格式、lint、类型/语言服务和 Skill-local tests。
7. 在可用的目标 Runtime / Host / Provider 上验证。
8. 用户审阅并明确批准后才写入 Skill Package。已写入版本与已验证快照一致时，后续调用才可选择确定性路径。

## 3. 从 SKILL.md 到 Python 的映射原则

| Skill 语义 | Python 实现责任 | 不允许的做法 |
|---|---|---|
| Inputs | 显式参数或 Runtime Invocation 输入 | 从全局变量、隐式环境猜参数 |
| Preconditions | 可验证的检查函数和 Runtime stage API | 把未知状态当 PASS |
| Operations | 调用正式 Capability / HostPort | 直接绕过 Provider 发协议请求 |
| Observations | 调用权威读取 Capability 并保留来源 | 将猜测或缓存描述成事实 |
| Postconditions | 根据 Observation 评估目标是否达成 | 仅凭 Operation 返回成功就宣告业务成功 |
| Side effects | 明确授权、Mutation / Receipt / 幂等和重试边界 | 静默重复执行不确定副作用 |
| Failure handling | 显式处理失败、UNKNOWN、UNRESOLVED 和安全停止 | 吞异常或把 UNKNOWN 转成 PASS |
| Examples | pytest fixtures / 参数化案例 | 将示例 Mock 数据当作生产契约 |

当前用户认可的旧 YAML Skill（含 when）可作为语义迁移和对照材料，用于逐项核对输入、选择条件、Precondition、Operation、Observation、Postcondition、结果和失败路径。它不是新 Python Skill 的第二真源，也不要求建设 YAML→Python Compiler。转换必须由作者 Agent 结合权威 Schema / Capability 和 Runtime 契约完成，并用真实测试验证。

## 4. Python 作者规则

- 使用 Runtime 明确支持的 Python 版本；当前 Runtime prototype 的开发环境默认 Python 3.11，但最终版本以正式 Runtime 支持矩阵为准。
- 优先普通 Python 函数和控制流，保持 Procedure 可独立阅读。
- 使用 @procedure、@node、@check 的具体要求必须等 Runtime 规范统一；当前 Runtime README 与随包 ca-skill-author 对 @check 存在直接冲突，生成器不得自行选择一边。
- when.py 是外部 Host / Resolver 可能消费的选择入口，不由 Runtime 执行；只有目标 Resolver 确认支持时才生成。
- contract.py 是否必需取决于 Host / Runtime 正式 Contract 绑定契约；不要重复定义已发布的 JSON Schema 或 Capability 对象。
- tests 使用 pytest 或项目已选定的标准测试工具；测试代码与 Runtime 生产依赖分离。
- 使用项目现有 uv / ruff 配置；不为单个 Skill 引入新框架。
- 不自动创建空的 tools、lib、tests、evals、references 或 assets 目录。

## 5. 生成策略

1. 先读取完整 SKILL.md 和所有明确引用的 references。
2. 对照实际可用的 Runtime API 和 Provider Capability；不可用能力标记为缺失。
3. 建立语义到实现的最小映射；不生成额外的计划 DSL 或静态 Graph IR。
4. 先写清楚一个可读的主 Procedure，再按真实复用需要拆 Node / helper。
5. 仅在有清晰边界时引入 Skill-local tools / lib。
6. 为关键正常路径、拒绝路径、失败路径和 UNKNOWN 路径补测试。
7. 代码生成后运行实际工具，不把模型自评当作检查结果。
8. 如果 Runtime 或 Provider 不可用，保留候选代码但标记未验证，不宣称“可直接运行”。

## 6. 代码更新与一致性

- SKILL.md 是行为说明；Procedure 是确定性实现；两者应保持语义一致但不复制大段内容。
- 对输入输出、副作用或失败行为的任何一侧修改，都必须检查另一侧。
- 若 Procedure 已实现而 SKILL.md 不完整，先从代码和测试提取事实，再更新文档；不得把未经验证的代码行为当成目标语义。
- 若 Procedure 缺失，SKILL.md 是生成依据；无法从可靠来源确定的行为必须标记未知。
- 不存在“文件存在即确定性”的推断。

## 7. 当前上游阻塞

| 事项 | 已知事实 | 必须完成的对齐 |
|---|---|---|
| Check 装饰器 | Runtime README 说明 @check 是核心装饰器；随包 ca-skill-author 指令要求普通函数、不使用 @check | 在 ca-runtime-next / 中央 Skill 规范统一后再生成 |
| Contract | Runtime README 有 SkillContract / contract.py 入口；作者 Skill 允许 contract.py 按需 | 明确最小 Skill 是否必须导出 Contract，以及由谁绑定 |
| Dynamic execute | Runtime 当前只有已绑定 Procedure 执行 prototype，没有正式动态代码执行入口 | 定义临时代码生命周期、Host 执行入口、审批、隔离和证据 |
| Resolver / when | when.py 由外部 Host / Resolver 消费，Runtime 不负责选择 | 明确当前实际 Resolver 支持范围 |
| OS 级隔离 | Runtime 无沙箱 | 在可信环境执行；未隔离前不开放不可信多租户执行 |

## 8. 验收场景

- 从 SKILL.md 生成的 Procedure 显式映射输入、Operation、Observation、Postcondition 和副作用。
- 不调用未发布或未绑定的 Capability。
- Operation 成功但 Postcondition 未 PASS 时，不宣称业务成功。
- UNKNOWN、Receipt 和 Reconcile 遵循 Runtime 真实语义。
- 动态执行的临时代码不会自动覆盖持久 Procedure。
- 用户要求固化后，生成持久 Procedure 和测试，并重新执行验证。
- Runtime API 不可用时如实报告 BLOCKED / NOT_AVAILABLE / NOT_RUN。
- 使用含 when 的现有 YAML Skill 做语义对照，不创建兼容 Compiler。

## 9. 关联

FD-001 总体设计；FD-003 SKILL.md；FD-005 知识；FD-007 工具；FD-008 验证。

## 10. 修订记录

| 日期 | 版本 | 修改 | 原因 | 关联 |
|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | 建立动态执行、确定性执行、Procedure 生成和晋级设计 | 明确 Skill 作者语义与 Runtime 执行边界 | IR-008；SR-009、006 |
| 2026-12-03 | 0.1.1 | 明确晋级写入授权及动态执行阻塞 | 对齐 FD-008 和 SR-006 | PR #6 |
| 2026-12-03 | 0.1.2 | 明确第二模型的输入和绑定依据 | 支持跨模型交付和资料导入 | IR-008、SR-008～010 |
