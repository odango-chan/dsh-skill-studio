# DSH Skill Studio · Agent 工作规则

## 1. 项目目标

本仓建设 Python-first CA Skill Authoring Environment，优先作为 DeepSeek Harness 插件运行，同时保留完整在线部署能力。产品要让 Agent 理解、生成、修改、检查和测试 Skill，并让用户在专业编辑器中审阅实际源码与变更。

本仓拥有：DSH 插件集成、Studio UI、Workspace/Source 编辑、Python 语言服务集成、Procedure trace 可视化、Agent authoring 工作流、在线部署与本仓测试。

本仓不拥有：Python Skill Runtime 语义、Host/Owner/Provider Capability 契约、CA-SL 1.6.0 规范、外部 Provider/Codec 实现。消费这些权威接口，不另造一套。

## 2. 当前 Python Skill 作者目标

以 [ca-runtime-next](https://github.com/odango-chan/ca-runtime-next) 的固定设计基线为目标：
- `SKILL.md` 是 Agent-facing 人类可读入口；Skill ID 来自 frontmatter 的 `name`。
- SKILL.md 是 Skill 的必需作者入口。`scripts/when.py` 仅在外部 Resolver 支持时使用；`scripts/contract.py` 是否必需由正式 Host / Runtime Contract 决定；`scripts/procedure.py` 用于确定性执行，动态执行的 SKILL.md-only 包不因此强制创建持久 Procedure。
- Procedure / Node / Check 的具体语法必须遵循中央接受的 CA Skill / Runtime 规范，Studio 不自行定义。当前 ca-runtime-next README / ADR 与随包 ca-skill-author 对 `@check` 的要求存在差异；统一前不得在 Studio 内冻结该语法。
- 四阶段必须区分：Precondition、Operation、Observation、Postcondition。
- Check 返回 `Verdict.PASS / FAIL / UNKNOWN`，不是 bool；Observation 获取事实，不是判断函数。
- Execution Outcome、Evidence、Receipt、Reconcile 是 Runtime/Host 的语义；Studio 只展示权威结果，不重新定义。
- Python Skill 是 trusted code，不是 sandbox；不能声称任意 Python 已被静态证明安全或确定。
- 当前 ca-runtime-next main `c006e773e8105eb608685bee65b8e94b13cc0992` 已有可测试的 Python Runtime prototype；尚无 CLI、Resolver、生产 Host/Provider 集成或 OS 级沙箱。Studio 不得把 prototype 测试当作生产 Runtime 可调用。
- 两种执行语义必须区分：动态执行是根据 SKILL.md 和本次请求生成临时 Python 后执行，默认不覆盖持久 Procedure；确定性执行直接调用已验证的持久 Procedure。将临时实现固化为 procedure.py 是用户明确发起的作者晋级操作，不是动态执行的隐式副作用。
- 当前随包 ca-skill-author 将动态路径描述为生成/优化持久 procedure.py，与上述动态调用语义不一致；统一前不得把该 Prompt 当作最终规范。Runtime README 与随包 Skill 对 @check / contract.py 也存在待对齐项。
- 不引入复杂 Capability Plan、决策模型或新的 Skill DSL；需求理解使用轻量、临时作者任务摘要。

Python-native convention 与 CA-SL 1.6.0 静态 DAG 是不同作者模型。不得宣称二者兼容，不建立 YAML 兼容层，不把 1.6.0 静态图规则移植成隐式 Python Compiler。

## 3. 功能设计与追踪

- IR 表达用户问题和产品意图；FD 是功能级详细设计；SR 是可实施、可验收需求。新增重要功能先完成 IR → FD → SR 追踪，不直接从架构文档跳到零散 SR。
- 每个一级功能对应一篇与功能树同编号、同名称的 FD。子功能沿用树中编号作为章节。CA Mode 作者功能以 [F04 CA Mode Authoring System](docs/FD/F04%20CA%20Mode%20Authoring%20System.md) 为详细设计入口；IR-008、SR-009、SR-010 定义需求追踪。
- Markdown / Python / YAML / JSON Schema / TypeScript 的职责遵循 F04；不得为了格式统一发明新 DSL。

## 4. 不做的事

- 不开发自定义 Skill Compiler、Python AST frontend、静态 Graph IR。
- 不引入 LangGraph 作为必需依赖。
- 不扫描任意 Python 源码并声称能还原所有动态分支。
- 不把 Procedure 可视化当作独立于 Python 源码的第二真源。
- 不执行浏览器中的 Python；代码执行只能委托给明确的 Host/Runtime 环境。
- 不在共享公开服务上执行不可信 Skill Python；首期在线部署限受控用户/可信工作区。
- 不复制 Compiler、Runtime、Capability Catalog 或 Provider 契约。
- 不恢复旧 Studio 的 Workbench/Console 模式切换，不增加第三栏。布局规则按宿主区分：DSH Web / Cordis Client 的当前产品布局仍按 F03 使用 DSH 官方 Document Preview 与原生 Dock 的 Source + Preview 双 Pane；VS Code Desktop Extension 默认打开 Text Editor，预览按需触发，使用 VS Code 原生编辑器组与预览能力，不强制双栏。
- 不通过 Patch VS Code Workbench、调用未公开内部 API 或禁用全部 Copilot 功能来控制其他扩展的 View；只能使用受支持的 VS Code Contribution / Extension API。

## 5. DSH 集成边界

- 优先使用 DSH 官方 Cordis Plugin / Bundle / Host-Client extension API。
- UI 通过 DSH 声明的 Slot/插件 UI 扩展点接入；不得修改 Harness 核心。
- 当前 POC 固定 DSH 0.2.2-rc.5 / `9c2670d3bce5275e0d1610272958121af87787bb`。DSH API 处于 Developer Preview，必须固定依赖版本/commit；升级需有兼容性验证。
- DSH Agent 是开发 Agent；CA Runtime 是 Skill 执行 Runtime。两者不可混为一谈。
- Studio Agent 使用 DSH 原生文件工具操作绑定 Workspace，权限、审批与文件改动反馈由 DSH 负责，详见 SR-005。
- DSH Tool/Host 操作遵循 DSH 权限审批，不在浏览器暴露 Provider Key。

## 6. 编辑与可视化原则

- Source 是唯一可编辑真源；Preview/Procedure View 是派生视图。
- DSH Web / Cordis Client 与 VS Code Desktop Extension 是不同宿主：前者使用 DSH 官方 Document Preview；后者优先使用 VS Code 内置 Markdown Preview 和 `markdown.previewStyles`。不得把两套 Preview API 混为一谈。
- VS Code Desktop Extension：源码默认打开、预览按需；使用 `editor/title` Preview 操作与 VS Code 原生布局；自定义预览按需通过 Custom Editor 注册。
- 预览必须反映当前未保存 buffer，不得静默展示过期内容；解析错误、外部修改冲突和资源释放必须明确处理。
- 源码编辑器处理未保存内容和外部变更冲突。Agent 文件修改通过 DSH 原生会话反馈查看。
- Execution Explorer 首期消费 Runtime 定义的 Node lifecycle、Check Verdict、Run Outcome、Mutation/Receipt 和 Evidence。无记录时显示 Source Outline 和缺失状态；Operation/Observation 详情只在 Runtime 提供版本化事件后接入，源码定位依赖可靠的 LSP 符号映射。
- 未观测分支必须标注为未覆盖/未知，不得把一次 Trace 描述成完整静态流程。
- Execution Explorer 为只读视图。节点和检查项可导航到源码；Python 修改在源码编辑器或 DSH Agent 会话中完成。

## 7. 在线部署原则

- 完整在线产品运行在受控主机上的 DSH Web，不是纯静态 GitHub Pages。
- DSH Host、Workspace、DSH_HOME 和凭据必须在服务器侧；Workspace 必须有持久化卷/备份策略。
- 浏览器不得持有模型 Provider Key、Owner Credential 或服务端秘密。
- 首期仅单用户/可信用户部署；未完成隔离、认证与授权前，不支持公共匿名、多租户或任意外部用户上传并执行 Python。
- GitHub Pages 可发布文档、Landing Page 或静态只读样例，不得宣称具备 DSH Agent / Python Runtime 能力。

## 8. 当前实现状态（2026-12-04）

- PR #4 / #5 的历史 POC 验收保留在 Git 中；正式 Bundle 唯一入口已统一到 `packages/skill-studio/`，CA Preset 与 `ca-skill-author` 随包发布，不保留旧 POC 实现。
- Pages 使用 `tools/pages/pack.mjs`、`examples/workspace/` 和 `lib/` Bundle；旧 Run #47064108788 是历史 POC 部署证据，不能作为新版 Pages PASS。
- 当前正式客户端为原生右侧栏只读 Studio（Bundle 0.2.0）：入口面板绑定当前 Session 的 Workspace；Source 是右侧栏原生 Tab + CodeMirror 6（Markdown/YAML/Python），Preview 是同一 Dock 布局中官方 Document Preview 的 `text` Tab，文件导航复用官方 `sidebar.files.navigator`；不再维护自制 Markdown Parser 或第二套分栏。
- 该版本仍没有保存、Agent 写入同步、Python Editor LSP、Runtime 或导入导出；固定 `0.2.2-rc.5` 的官方 Markdown 渲染器只把 HTTP(S) 链接渲染为可点击链接，相对引用在 Preview 内不可点击（BLOCKED，未另写解析器）。
- 详细能力边界见 docs/design/00-existing-capability-inventory.md；产品重组见 docs/design/01-product-functional-reorganization.md。

## 9. 治理要求

- 采用 Next 的 IR/SR/Issue/PR/Commit/Test/Evidence 可追溯方式，但按风险分层，不照搬所有系统级门禁。
- 正式语义、公开 API、Package 格式、Workspace 持久化、源码完整性、权限/安全、DSH Host 边界和部署安全变化必须有 SR 与设计记录。
- 低风险 UI/UX、文案、布局和展示改动走快速通道：小 PR、相关测试、CI；Issue 可选，不要求每项新建 IR/SR 或独立设计评审。
- SR 是需求与验收范围的权威记录；Issue 是实施任务与审计记录；PR/Commit/测试结果必须回填。
- 状态必须真实区分 DRAFT、READY、IN_PROGRESS、IMPLEMENTED、VERIFIED、BLOCKED、SUPERSEDED、CANCELLED。
- Design Accepted ≠ Implemented ≠ PASS；CI PASS 不替代语义验收。
- 未获明确授权不得合并 PR、发布 npm 包或部署生产服务。

## 10. 变更记录

| 日期 | 作者/模型 | 章节 | 变更 | 原因 | 关联 |
|---|---|---|---|---|---|
| 2026-12-02 | GPT-6.2（ChatGPT） | 全文 | 建立 Python-first、DSH 插件、trace view、在线部署与轻量治理边界 | 新仓初始化 | Issue #1 |
| 2026-12-03 | GPT-6.2 | §2–§3 | 明确动态调用、确定性 Procedure 和作者晋级，增加 IR→FD→SR 功能设计链 | 避免混淆动态执行与持久 Procedure 生成 | IR-008；FD-001～FD-009 |
| 2026-12-02 | Codex | §4–§5 | 对齐 Studio Agent 写入边界与 Execution Explorer 记录 | 首轮评审 | PR #2；SR-004、SR-005 |
| 2026-12-02 | Codex | §1、§4–§5 | 改用 DSH 原生文件工具，执行图只读 | 用户确认产品边界 | PR #2；SR-004、SR-005 |
| 2026-12-04 | DeepSeek Harness | §8 | 记录原生 Studio：右侧栏 CodeMirror Source + 官方 Document Preview、官方文件导航与固定版本相对链接限制 | 复用 DSH 原生 UI 的整改 | F02/F03；PR #8 后续 |
| 2026-12-08 | GPT-6.2 | §4、§6 | 区分 DSH Web 双 Pane 与 VS Code Desktop 源码优先、按需预览；禁止通过 Workbench Patch 控制其他扩展 View | 统一两个宿主的预览边界 | F03；Issue #15、#16 |
