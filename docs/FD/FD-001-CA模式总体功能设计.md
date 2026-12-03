# FD-001：CA 模式总体功能设计

> 版本：0.1.0 · 状态：DRAFT（待评审）· 日期：2026-12-03  
> 上游：IR-008、IR-001、IR-004  
> 关联：SR-005、SR-009、SR-010  
> 详细子设计：[FD 总索引](FD%20总索引.md)

## 1. 功能目标

CA 模式的核心价值是：用户只提供少量自然语言提示，系统就能利用当前 Workspace、既有 Skill、公共规范、Schema、Capability 和专用工具，生成一份符合 CA Skill 规范、能够被目标 Agent 使用的 SKILL.md；在具备确定性条件时，进一步生成、验证可直接执行的 Python Procedure。

CA 模式不是普通聊天窗口，也不是代码补全按钮。它是一套面向 Skill 的作者工作流，覆盖理解、复用、描述生成、Procedure 生成、验证、修复和交付。

## 2. 产品与系统边界

| 组件 | 拥有的职责 | 不负责 |
|---|---|---|
| DSH Agent / Session / Preset | Agent Loop、会话、上下文、工具调度、权限审批、原生 Chat | CA Skill 规范、业务 Capability 语义 |
| CA 模式作者规则 | 需求理解、Skill 作者流程、任务提示词选择、生成与审查策略 | 第二套 Agent Loop、独立 Session |
| SKILL Studio | Workspace 浏览、Source 编辑、Preview、语言服务、诊断和结果呈现 | 自有文件系统、Diff Patch、Compiler、Runtime |
| CA Runtime | 已绑定 Skill 的 Python Procedure 执行、Node 记录和执行语义 | Skill 发现、when 选择、Schema Registry、协议实现 |
| Host / Resolver | 入站校验、Skill 选择、Invocation 和 Contract 绑定、授权及 Provider 调用边界 | 将领域语义塞入 Runtime |
| Owner / Provider / Codec | Capability 身份、Callable、Schema、协议操作和权威事实 | Skill 作者交互 |
| Knowledge / Prompt / Tool Catalog | 可检索知识、版本化提示词、CA 语义查询和验证入口 | 复制权威 Schema 或实现外部 Provider |

CA 模式必须运行在 DSH 原生 Agent 中。任务提示词可以分阶段切换，但不创建多个 Agent，也不建立自定义调度循环。

## 3. 核心作者流程

~~~text
少量自然语言需求
   │
   ▼
读取当前 Workspace / Skill / 项目约定
   │
   ▼
检索已存在的 Skill、Schema、Capability 和可信示例
   │
   ▼
形成轻量作者任务摘要
   │
   ├── 关键事实缺失 ──► 向用户提出一个必要澄清
   │
   ▼
生成 / 更新 SKILL.md
   │
   ▼
选择本次执行路径
   ├── 动态执行：由 SKILL.md + 本次请求生成临时 Python，再按授权执行
   └── 确定性执行：调用已验证的持久 procedure.py
   │
   ▼
如需确定性实现：生成或优化持久 procedure.py 和测试
   │
   ▼
规范 / Schema / 静态检查 / 测试 / Runtime 验证
   │
   ▼
必要时根据真实错误证据修复
   │
   ▼
用户审阅文件与结果，交付 Skill
~~~

该流程中的“作者任务摘要”只是 Agent 内部的轻量工作上下文，帮助维持需求、已知事实、来源和未决问题；不引入名为 Capability Plan 的新 DSL，不要求用户填写复杂表单，也不默认持久化一份额外计划文件。

## 4. 两种执行模式与作者操作的区别

必须区分“Skill 如何被调用”与“作者如何生成或维护源码”。

### 4.1 动态执行（Invocation-time Dynamic）

- 以 SKILL.md 作为主要语义说明。
- 每次调用时结合本次请求、已检索知识、当前上下文和允许使用的工具，生成本次调用所需的 Python 候选代码。
- 候选代码属于本次调用的临时执行产物；默认不覆盖或写入持久 scripts/procedure.py。
- 执行必须经过明确的信任、权限和执行环境门禁；不得把 DSH 文件审批误称为 Python 沙箱。
- 本次生成的代码、输入摘要、依赖版本、审批和执行结果必须能够关联到本次调用证据。
- 运行后不自动宣称该 Skill 已有确定性 Procedure。

### 4.2 确定性执行（Deterministic）

- Skill 有一份持久化的 scripts/procedure.py。
- 该实现与 SKILL.md 声明的输入、输出、前置条件、操作、副作用和失败行为一致。
- 通过适用的静态检查、测试和目标 Runtime 验证，并记录实际验证证据。
- 后续调用直接执行已验证的 Procedure，不在每次调用时重新生成代码。
- 源码或契约变化后，原验证结论失效或需要重新确认，不能仅凭文件仍存在就继续标记为已验证。

### 4.3 Procedure 晋级（Authoring Promotion）

动态执行产生的临时实现可以被用户要求“固化”为确定性 Procedure。这是独立的作者操作，不是动态执行的隐式副作用：

1. 读取 SKILL.md、临时生成记录和本次执行证据。
2. 重新生成或整理持久 scripts/procedure.py。
3. 补齐必要的 Skill-local tests。
4. 检查契约、依赖、失败路径和副作用。
5. 通过目标 Runtime 验证。
6. 用户审阅并确认写入后，后续调用才可选择确定性执行。

不能因为一次动态运行成功就自动晋级。动态代码与持久 Procedure 的职责、生命周期和验证状态必须分开。

## 5. 用户交互原则

- 用户可以用一句话开始；先读取已有上下文和知识，不要求先填写完整需求表。
- 先查已有 Skill，再决定新建还是修改；同一能力不得仅因名称不同重复创建。
- 只有会改变行为、安全边界、Capability 选择或副作用的关键未知项才询问用户。
- 一次只提出一个最重要的澄清问题；可从可靠 Schema、项目配置和已验证示例中补齐的信息不再询问。
- 生成内容先写入用户指定或默认的项目级 Skill 目录；不得静默覆盖旧文件。
- 文件写入、执行和 Procedure 晋级使用 DSH 原生权限与审批。
- 结果必须说明哪些文件已生成、采用哪种执行模式、哪些检查实际运行、哪些尚未验证。

## 6. 最小可用交付物

一份最小 Skill 不需要机械创建全部目录。根据功能按需创建：

- 必需：SKILL.md，含 DSH 可识别的 name 和 description 元数据。
- 动态执行：SKILL.md 及其明确引用的知识和资源；本次调用生成临时 Python，不默认创建持久 Procedure。
- 确定性执行：SKILL.md、目标 Runtime 要求的 Procedure 入口、必要依赖和适用测试。
- 可选：when.py、contract.py、scripts/lib、scripts/tools、tests、evals、references、assets。
- 不得因为示例树存在就创建空目录或空文件。

when.py、contract.py 和 Procedure 装饰器的最终要求以中央 CA Skill / Runtime 规范为准。当前 Runtime README 与随包 ca-skill-author 对 contract.py / @check 存在约定差异，统一前不得将某一种写法冻结到 Studio 生成模板中。

## 7. 质量状态

作者流程不得只提供一个模糊的“成功”标签。至少区分：

| 状态维度 | 含义 |
|---|---|
| SPEC_DRAFT | SKILL.md 已生成，尚未完成规范检查 |
| AUTHORING_READY | DSH 可发现 Skill，SKILL.md 规范有效，必要知识与工具依赖可解析；仅表示作者说明可用，不代表 Python 可执行 |
| DYNAMIC_EXECUTION_READY | 目标 Host / Runtime 有正式动态执行入口，且本次输入、代码快照、授权和信任门禁已具备；不代表执行成功 |
| SPEC_VALID | 元数据、结构、必需语义和引用检查通过 |
| DYNAMIC_READY | 本次动态路径所需上下文、工具和信任条件已满足；不代表临时代码已执行 |
| PROCEDURE_CANDIDATE | 持久 Procedure 已生成或修改，尚未验证 |
| PROCEDURE_TESTED | 适用静态检查和 Skill-local tests 已通过 |
| RUNTIME_VERIFIED | 在指定 Runtime / Host / Provider 版本下真实验证通过 |
| DETERMINISTIC_READY | 持久 Procedure 与 SKILL.md 一致，测试及目标 Runtime 验证满足确定性调用要求 |
| BLOCKED / UNKNOWN | 关键依赖、事实或结果不可确定，不能宣称可用 |

“可用 Skill”必须说明是 AUTHORING_READY、DYNAMIC_EXECUTION_READY 还是 DETERMINISTIC_READY；不能只显示一个笼统的 Ready。AUTHORING_READY 不等于能执行 Python。动态执行当前因缺少正式 Host / Runtime 临时执行入口和隔离边界而不能被认定为已可用。

这些是设计中的状态维度，不意味着必须新增一套数据库状态机。可以由 DSH 工具结果、源码版本和证据计算展示。

## 8. 安全与信任边界

- Python 是 trusted code，不是沙箱。
- DSH 文件权限审批不等于 Python 进程隔离。
- 动态生成的 Python 与持久 Procedure 都必须经过 Host 侧受控执行入口。
- 没有 OS 级隔离前，不得向公共匿名、多租户或不可信 Skill 提供自动执行。
- 不允许模型自行编造 Capability、Callable、Schema、Receipt 或 Evidence。
- 外部操作必须走正式 HostPort / Capability / Provider 边界，不允许 Procedure 自行发网络请求绕过授权。

## 9. 非目标

- 不建设第二个 Agent Loop 或多 Agent 编排框架。
- 不引入复杂 Capability Plan、决策模型或新的 Skill DSL。
- 不自建 YAML Compiler、Python AST Compiler 或静态 DAG。
- 不复制 3GPP OpenAPI、Codec 契约、Capability Catalog 或 CA Runtime。
- 不在 Studio 内重新实现 DSH 文件编辑、审批、Terminal 和 Session。
- 不把动态生成一次成功等同于确定性实现已验证。

## 10. 验收场景

1. 用户只提供简短目标，CA 能发现已有 Skill 和相关知识，生成完整 SKILL.md 草稿。
2. 信息足够时不要求用户填写长表单；存在关键未知项时只询问最必要的问题。
3. 已有可用 Skill 时优先复用或修改，不重复创建。
4. 仅有 SKILL.md 的 Skill 可走动态路径；每次调用生成的临时代码不静默覆盖持久 Procedure。
5. 有已验证 Procedure 的 Skill 直接走确定性路径，不重复生成代码。
6. 用户明确要求固化时，CA 生成持久 Procedure、测试并走验证门禁。
7. 生成或测试失败时，CA 根据真实工具输出修复；未执行的 Runtime 验证保持 NOT_RUN。
8. 所有文件修改、执行和晋级都经过 DSH 原生审批；结果可追溯到源码版本和验证证据。

## 11. 关联设计

- 需求理解：[FD-002](FD-002-需求理解与作者规划.md)
- SKILL.md：[FD-003](FD-003-SKILL描述生成与优化.md)
- Python Procedure：[FD-004](FD-004-PythonProcedure生成与维护.md)
- 公共知识：[FD-005](FD-005-公共知识体系.md)
- 提示词：[FD-006](FD-006-专用提示词体系.md)
- 专用工具：[FD-007](FD-007-CA专用工具体系.md)
- 验证修复：[FD-008](FD-008-验证修复与交付证据.md)
- 语言和格式：[FD-009](FD-009-语言与文件格式选择.md)

## 12. 修订记录

| 日期 | 版本 | 修订者/模型 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | GPT-6.2 | 建立 CA 模式端到端功能设计，明确动态执行、确定性执行和 Procedure 晋级 | 将 CA 模式从简单 Agent Preset 提升为完整作者能力 | IR-008；SR-009、010 |
