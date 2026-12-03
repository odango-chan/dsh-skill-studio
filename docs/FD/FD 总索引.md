# 功能级详细设计（FD）总索引

> 版本：0.1.1 · 状态：DRAFT（待评审）· 日期：2026-12-03  
> 上游：IR-008（CA 模式从少量提示词生成可用 Skill）；关联 IR-001、IR-002、IR-004、IR-005、IR-007  
> 设计原则：先定义产品功能，再将明确、可独立验收的需求分解为 SR。FD 是 IR 与 SR 之间的功能设计层。

## 1. 文档职责

- IR：说明用户问题、目标结果、范围和非目标。
- FD：定义产品功能如何工作，包括流程、交互、输入输出、规则、异常、依赖和职责边界。
- SR：将 FD 中明确的功能要求切分为可实施、可验收的需求范围。
- Issue / PR / Commit / Test / Evidence：记录实际实施和验证，不反向替代设计。

FD 不另造 Runtime 语义、Capability Plan、Compiler、Agent Loop 或 Skill DSL。需要在 Agent 内部组织上下文时，使用轻量、临时的作者任务摘要，不把它升级为用户必须维护的新模型或持久化产物。

## 2. 功能设计目录

| FD | 名称 | 主要功能 | IR | SR |
|---|---|---|---|---|
| [FD-001](FD-001-CA模式总体功能设计.md) | CA 模式总体功能设计 | 产品定位、端到端流程、执行模式、状态和边界 | IR-008、IR-001、IR-004 | SR-005、009、010 |
| [FD-002](FD-002-需求理解与作者规划.md) | 需求理解与作者规划 | 少量提示词、上下文发现、复用判断、必要澄清 | IR-008、IR-004 | SR-009、005 |
| [FD-003](FD-003-SKILL描述生成与优化.md) | SKILL 描述生成与优化 | 规范 SKILL.md 生成、检查和维护 | IR-008、IR-002、IR-007 | SR-009、002、008 |
| [FD-004](FD-004-PythonProcedure生成与维护.md) | Python Procedure 生成与维护 | 动态执行、确定性执行、代码生成、优化和晋级 | IR-008、IR-005 | SR-009、006 |
| [FD-005](FD-005-公共知识体系.md) | 公共知识体系 | 规范、Schema、Capability、领域知识和示例 | IR-008、IR-004 | SR-010 |
| [FD-006](FD-006-专用提示词体系.md) | 专用提示词体系 | 基础规则、任务提示词、版本和评估 | IR-008、IR-001 | SR-010、005 |
| [FD-007](FD-007-CA专用工具体系.md) | CA 专用工具体系 | DSH 原生工具复用、语义查询和验证工具 | IR-008、IR-001、IR-005 | SR-010、005、006 |
| [FD-008](FD-008-验证修复与交付证据.md) | 验证、修复与交付证据 | 分层门禁、修复循环、可用状态和证据 | IR-008、IR-005 | SR-009、006 |
| [FD-009](FD-009-语言与文件格式选择.md) | 语言与文件格式选择 | Markdown、Python、YAML、JSON Schema、TypeScript 的边界 | IR-008、IR-002、IR-005、IR-007 | SR-009、010、002、003、006、008 |

## 3. CA 模式功能分解

| 功能编号 | 功能 | 说明 | FD |
|---|---|---|---|
| F04.01 | 少量提示词输入 | 用自然语言描述目标，不强迫用户填写长表单 | FD-002 |
| F04.02 | Workspace / Skill 发现 | 复用现有 Skill、项目约定、测试和文件 | FD-002 |
| F04.03 | 需求理解与作者任务摘要 | 形成轻量工作摘要，识别未知项和阻塞问题 | FD-002 |
| F04.04 | 公共知识检索 | 按来源、版本和权威性检索规范及领域知识 | FD-005 |
| F04.05 | 提示词编排 | 同一个 DSH Agent 按任务阶段使用专用提示词 | FD-006 |
| F04.06 | SKILL.md 生成与优化 | 生成清晰、完整、可被 Agent 使用的 Skill 说明 | FD-003 |
| F04.07 | Python Procedure 生成、优化与晋级 | 从 Skill 语义生成或维护 Python 实现 | FD-004 |
| F04.08 | CA 专用语义工具 | Skill、Schema、Capability、Contract 查询与校验 | FD-007 |
| F04.09 | 质量验证与修复 | 规范、契约、静态检查、测试和 Runtime 分层验证 | FD-008 |
| F04.10 | 执行模式选择 | 区分动态执行与确定性执行；持久化晋级归 F04.07 | FD-001、004 |
| F04.11 | 结果说明与证据 | 报告变更、执行模式、检查结果和未验证事项 | FD-001、008 |

## 4. 功能与需求追踪

其余 IR 行的 SR 列汇总对应 FD 的主责和协作 SR，归属以各 SR 总索引为准。

| IR | FD | SR | 追踪说明 |
|---|---|---|---|
| IR-008 | FD-001～FD-009 | SR-009、SR-010 | CA 作者能力的主需求，协作 SR 见 §2 |
| IR-001 | FD-001、FD-006、FD-007 | SR-005、SR-006、SR-009、SR-010 | DSH Agent、Preset、Session、Tools 和权限边界 |
| IR-002 | FD-003、FD-009 | SR-002、SR-003、SR-006、SR-008、SR-009、SR-010 | 同一 Workspace 中的 Skill 源码与编辑体验 |
| IR-004 | FD-001、FD-002、FD-005 | SR-005、SR-009、SR-010 | Agent 安全修改与作者能力 |
| IR-005 | FD-004、FD-007、FD-008、FD-009 | SR-002、SR-003、SR-005、SR-006、SR-008、SR-009、SR-010 | Python 工具链与 Runtime 验证 |
| IR-007 | FD-003、FD-009 | SR-002、SR-003、SR-006、SR-008、SR-009、SR-010 | Package 结构、模板和示例 |

## 5. 设计与验收原则

1. 每项功能先有明确的用户价值和边界，再决定是否需要独立 SR。
2. SR 必须回链 IR 和 FD；FD 必须列出关联 SR。
3. 一项功能可以映射多个 SR，一个 SR 也可以覆盖同一功能域中紧密耦合的验收要求。
4. DSH、CA Runtime、Owner/Provider、Schema Registry 的现有能力优先复用；FD 只定义 Studio 如何消费。
5. 动态执行与确定性执行是两种不同的调用行为；“生成并保存 Procedure”是作者操作，不应与动态执行混为一谈。
6. 生成、规范有效、可动态使用、Procedure 测试通过、Runtime 验证通过是不同状态。
7. 设计未确认的上游接口必须标记为待决策，不在 Studio 中发明兼容语义。

## 6. 当前设计阻塞与待决策

| 项目 | 当前事实 / 冲突 | 处理原则 |
|---|---|---|
| 动态执行定义 | 用户定义为根据 SKILL.md 和本次请求生成 Python 后执行；现有随包 ca-skill-author 将动态路径描述为写入持久 procedure.py | 本 FD 采用“本次调用临时生成”定义；持久化为独立的作者晋级操作，后续需同步修订随包 Prompt |
| Check 装饰器 | ca-runtime-next README 要求 @check；当前随包 ca-skill-author 指令要求普通函数且不使用 @check | 等上游统一后再冻结 Procedure Prompt 和生成器规则 |
| Contract 入口 | Runtime README 描述 contract.py / SkillContract；随包作者 Skill 表述为按需 | 由 Runtime/Host 规范确认是否必需，不由 Studio 强制创建 |
| when 入口 | Runtime 说明 when.py 可由外部 Host/Resolver 加载，Runtime 不执行 | Studio 只消费正式 Resolver 契约，不把 when 误放入 Runtime |
| 动态 Python 执行安全 | 当前 Runtime 没有 OS 级沙箱，Python 属于 trusted code | 未建立隔离和审批前，不对不可信包或公共多租户开放自动执行 |
| Schema 权威 | SBI OpenAPI、Codec 契约和 Capability 由外部仓库维护 | 检索、引用和校验，不复制或臆造定义 |

## 7. 分阶段设计交付

- D0：接受 IR-008 和 FD 结构，明确两种执行模式及边界。
- D1：统一 Skill / Runtime 作者规范，解决 Check、Contract、when 的上游冲突。
- D2：设计 Knowledge、Prompt、Tool Catalog 的最小可用数据契约。
- D3：以一个真实、已验证的 PDU Session Create → Modify → Release Skill 做作者流程走查。
- D4：形成 SR-009 / SR-010 的实施切片，再单独授权实现。

## 8. 修订记录

| 日期 | 版本 | 修订者/模型 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | GPT-6.2 | 建立 FD 总索引、功能分解和 IR/FD/SR 追踪 | 补齐 IR 与 SR 之间缺失的功能级详细设计 | IR-008；PR #6 |
| 2026-12-03 | 0.1.1 | Codex | 对齐 FD 与功能树、IR / SR 追踪 | 消除条目映射和晋级归属差异 | PR #6 |
