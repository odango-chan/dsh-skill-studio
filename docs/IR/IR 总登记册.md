# IR 总登记册

> 版本：0.1.8 · 状态：DRAFT · 更新日期：2026-12-09  
> 编号规则：IR-NNN，永久稳定，不复用、不重新分配。

IR 描述要解决的用户问题和预期结果；SR 是实施范围与验收条件的权威记录。一个 IR 可分解多个 SR；一个 SR 至少回链一项 IR。

## IR-001：将 DSH 作为 Skill Studio 的 Agent 宿主

**状态：DRAFT**

- **问题：** 旧 Studio 的 AI 主要是聊天/提案入口，缺少真正的 Agent 工作流；自行实现 Agent Loop 会重复建设。
- **意图：** 复用 DSH Agent、Session、Tool、Workspace 与 Cordis 插件机制，将 CA Skill 专用能力做成 DSH 插件。
- **预期结果：** Agent 可在明确权限下理解 Workspace、调用 CA 专用工具并提出多文件变更；Studio 提供专业编辑与审阅。
- **范围：** DSH Plugin/Bundle、Host/Client、UI Slot、Agent 工具集成。
- **非目标：** 不在 Studio 内实现第二套通用 Agent Loop；不把 DSH Agent 与 CA Skill Runtime 混为一谈。
- **SR：** SR-001、SR-005。

## IR-002：建立 Python-native Skill 的 Source-first 作者工作区

**状态：DRAFT**

- **问题：** 原 YAML/Compiler 工作台不再适合新的 Python-native 作者模型。
- **意图：** 以 `SKILL.md` 和 `scripts/*.py` 为真实源码，支持 Package 浏览、编辑和保存。
- **预期结果：** 作者可直接编辑 SKILL.md 和所需 Python 源码；when.py、contract.py、procedure.py 的必需性和加载约定以中央 CA Skill / Runtime 规范为准；所有视图都回链源码。
- **范围：** Workspace、Package 浏览、编辑器、语言服务。DSH Client 侧的 Workspace/Skill 导航属于 B 产品线；A 产品线独立的只读 Package Explorer 与 Skill Python Extension 以 [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23) 为准，不由本 IR 定义其运行时。
- **非目标：** 不提供 CA-SL 1.6.0 YAML 兼容模式；不保留旧 Compiler 面板作为新模型的权威入口。
- **SR：** SR-002、SR-003。

## IR-003：用真实 Runtime 记录重做 Procedure 可视化

**状态：DRAFT**

- **问题：** 旧流程图依赖静态 YAML DAG；普通 Python 控制流不能在没有 AST/Graph IR 的情况下被可靠还原为完整静态图。
- **意图：** 展示 Runtime 实际记录的 Node lifecycle、Check Verdict、Run Outcome、Mutation/Receipt 和 Evidence。
- **预期结果：** 用户能查看一次或多次 Run 的实际 Node 调用树、执行顺序、检查结果和源码位置；未记录的分支/事件不被伪造。
- **范围：** Runtime record ingestion、调用树/时间线、运行对比、源码跳转。
- **非目标：** 不自建 Python AST Parser、静态 Graph IR 或自定义 Compiler；不推断未提供的 Operation/Observation 事件；首期不通过图形操作修改 Python 源码。
- **SR：** SR-004。

## IR-004：让 Agent 能安全、可审阅地修改 Skill

**状态：DRAFT**

- **问题：** 单纯聊天生成代码不够，Agent 需要能跨文件理解、提出、验证和迭代修改。
- **意图：** 在 Studio 工作区复用 DSH Agent 文件工具与权限流程，并提供 CA 创作上下文。
- **预期结果：** Agent 使用 DSH 原生工具修改 Skill，用户可在原生会话内查看实际改动；源码编辑器感知文件变更。
- **范围：** Workspace context、Catalog/Schema discovery、DSH 文件工具、权限审批和原生改动反馈。
- **非目标：** 不允许 Agent 绕过 Review 直接覆盖用户文件；不自建通用 Agent 平台。
- **SR：** SR-005。

## IR-005：以标准工具链替代自建 Compiler

**状态：DRAFT**

- **问题：** Python-native Skill 不需要再维护一套 YAML Compiler，但仍需要编辑诊断和可重复测试。
- **意图：** 使用 Python LSP、标准 lint/type 工具、pytest 与真实 Runtime 结果。
- **预期结果：** 语法/类型/测试/Runtime 结果分层展示，不把编辑器诊断冒充业务执行 PASS。
- **范围：** LSP、pytest、Runtime CLI/接口接入。
- **非目标：** 不实现自定义 Compiler/AST frontend；不在 Runtime 尚未实现时虚报集成。
- **SR：** SR-003、SR-006。

## IR-006：保留完整在线 Studio 能力

**状态：DRAFT**

- **问题：** 不能因转向 DSH 插件而失去可远程访问的在线工作台。
- **意图：** 通过受控主机上的 DSH Web 部署提供完整 Agent + Editor；Workspace 与 DSH_HOME 持久化。
- **预期结果：** HTTPS 在线访问、服务器侧凭据、重启后 Workspace 恢复、可升级/回滚。
- **范围：** Hosted DSH Web、反向代理、持久化卷、备份与部署验证。
- **非目标：** 首期不支持公共匿名、多租户和不可信 Python 代码执行。
- **SR：** SR-007。

## IR-007：保持 Skill Package 可移植

**状态：DRAFT**

- **问题：** Skill 作者成果不能锁死在某个 DSH Session 或 Workspace。
- **意图：** 支持模板、目录/ZIP 导入导出和可复现样例。
- **预期结果：** Skill Package 可在本地与在线工作区之间搬运，资源结构完整。
- **范围：** 模板、导入/导出、包结构校验、示例。
- **非目标：** 不在 Studio 中发布/签名正式 Runtime Artifact；不接管 Bundle Publisher。
- **SR：** SR-008。

## IR-008：从少量提示词生成规范且可用的 CA Skill

**状态：DRAFT**

- **问题：** 用户不应先掌握 CA Skill 规范、Schema、Capability 和 Python Runtime 才能创建 Skill；仅有普通聊天生成代码也无法保证 Skill 完整、可复用和可验证。
- **意图：** 以少量自然语言提示为入口，复用当前 Workspace、已有 Skill、公共知识、专用提示词和语义工具，生成规范的 SKILL.md；需要确定性执行时进一步生成、验证和维护 Python Procedure。
- **预期结果：** 用户能快速获得可审阅、可使用的 Skill；动态执行和确定性执行边界清晰；生成、测试、Runtime 验证和晋级状态可追溯。
- **范围：** 需求理解与轻量作者摘要、Skill 复用、SKILL.md 生成、动态 Python 生成、确定性 Procedure 生成/优化/晋级、公共知识、Prompt Library、CA 语义工具、验证修复和证据报告。
- **非目标：** 不建立第二套 Agent Loop、Capability Plan DSL、Skill DSL、Compiler、Runtime、Schema Registry 或通用多 Agent 编排框架；不复制 DSH 原生文件、终端和审批能力。
- **交付验收：** 项目资料可配置，Schema 可单独导入。MAS 业务依据随包交付，另一模型在干净会话中能从 SKILL.md、references/ 及固定契约生成候选并接受独立行为检查。
- **追踪：** [F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)；主责 SR-009、SR-010，协作 SR-002、SR-003、SR-005、SR-006、SR-008。

## 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 7 项 IR 初稿 | 新仓初始化 | Issue #1 |
| 2026-12-02 | 0.1.1 | GPT-6.2（ChatGPT） | IR-002、IR-007 | 分离源编辑工作区与 Package 可移植性 | 避免需求和 SR 范围重复 | SR-002、SR-008 |
| 2026-12-02 | 0.1.2 | GPT-6.2（ChatGPT） | IR-003 | 限定为当前 Runtime 已描述的 Node/Verdict/Outcome/Receipt/Evidence 记录 | 不把未定义的事件流当成上游已支持能力 | SR-004；PR #2 |
| 2026-12-02 | 0.1.3 | Codex | IR-004 | 定义 DSH 原生 Agent 修改与源码刷新 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
| 2026-12-03 | 0.1.4 | GPT-6.2 | IR-008 | 新增少量提示词生成规范 Skill 的产品意图 | 补齐 CA 模式核心用户价值及功能到 SR 的追踪入口 | FD-001～FD-009；SR-009、010 |
| 2026-12-03 | 0.1.5 | Codex | IR-008 | 补齐 FD 链接和 SR-003 协作追踪 | 对齐 F04 与 FD 总索引 | PR #6 |
| 2026-12-03 | 0.1.6 | Codex | CA Mode | 补充 IR-008 可移交目标 | 支持跨模型交付和资料导入 | IR-008、SR-008～010 |
| 2026-12-03 | 0.1.7 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
| 2026-12-09 | 0.1.8 | DeepSeek Harness | IR-002 | 明确 IR-002 不定义 A 产品线跨 Extension 运行时；Package 浏览归属拆分给 Issue #23 | PR #24 第二轮架构整改 R08 | PR #24；Issue #20/#23 |
