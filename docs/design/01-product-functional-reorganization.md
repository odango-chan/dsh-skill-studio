# SKILL Studio 产品与功能重组方案

> 版本：0.2.5 · 状态：ARCHIVED DESIGN BASELINE · 日期：2026-12-10  
> 前置依据：[既有能力盘点](00-existing-capability-inventory.md)  
> 产品名称：SKILL Studio · DSH Agent Preset：CA 模式

## 1. 产品定义

CA 模式的功能级详细设计以 [F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md) 为准；上游需求意图见 IR-008，实施验收范围见 SR-009 / SR-010。

**SKILL Studio 是面向 Python-native CA Skill 的开发工具家族，包含两条运行时边界不同的产品线。**

- **A：SKILL Studio VS Code Extension Suite**：由独立的 Package Explorer、Skill Python 两个 TypeScript Extension 和仅负责组合安装的 Pack 组成。A 直接使用 VS Code / Workspace API，不依赖 DSH Runtime、Session、Profile 或 Workspace Bridge。
- **B：SKILL Studio DSH 产品线**：包括 DSH Cordis Plugin Bundle、CA Mode Agent Preset，以及 VS Code Secondary Side Bar 中承载真实 DSH Web UI 的 Chat 集成。B 复用 DSH 的 Agent、Session、Tool、Permission 和插件生命周期。
- **CA 模式不是第三个产品，也不是独立 Runtime**：它是 DSH 原生 Agent Preset，负责作者工作流；正式 Skill 执行语义仍由 ca-agent-next / ca-runtime-next 等权威项目提供。

两条产品线共享 Skill 作者目标和上游契约，但不得把 B 的 DSH 依赖引入 A，也不得把 A 的 Package Explorer 等同于 DSH 原生文件导航。

**独立 Package Explorer 边界：** Package Explorer 是 SKILL Studio 产品家族中的独立 TypeScript VS Code Extension，使用自己的 Activity Bar View Container，与 DSH Client 的 Workspace / Skill Navigator 分离。它没有 DSH Client、DSH Core、Session/Profile 或 Workspace Bridge 运行依赖。DSH 的导航侧栏不能再被称为 Package Explorer。

**两个 Extension 的边界：** Package Explorer 与 Skill Python 都没有 DSH 运行时依赖；Skill Python 只通过 `extensionDependencies` 功能依赖 Package Explorer，两者均以 VS Code 原生 API / Workspace API 工作。Procedure 由用户直接编辑工作区，或未来由 B 产品线的 DSH Chat（DSH Web 右侧 Studio/Chat 或 SKILL Studio VS Code 扩展 0.4.0 的 Secondary Side Bar DSH Chat）的 CA 模式生成/修改，**不由 Extension 生成**；Schema → Python 生成（含 `generated/python/`）DEFERRED。

## 2. 目标用户工作流

### 2.1 DSH Web / Cordis Client：浏览与维护现有 Skill

1. 打开 DSH Session 和对应 Workspace。
2. SKILL Studio 通过 DSH Workspace 发现 Skills。
3. 在 Explorer 中选择 Skill，查看 SKILL.md 和完整关联文件。
4. 在 Source Editor 中直接编辑源文件。
5. 右侧 Preview 根据当前文件提供 Markdown 或适用的只读视图。
6. 保存、重新打开和切换文件时保留正确的文件身份、版本和未保存状态。

### 2.2 使用 CA 模式创建或优化 Skill

1. 用户在 DSH 原生 Agent Preset 中选择 CA 模式。
2. CA Agent 加载 ca-skill-author，从 Workspace 配置或用户导入的资料中选取业务说明、OpenAPI、JSON Schema 和相关依赖。
3. 先理解需求和已有实现，再决定复用、创建或修改哪个 Skill。
4. 将采用的业务依据整理入 references/，在 SKILL.md 中说明适用条件、输入输出、顺序与完成证据。以新会话换模型读取交付包、解析固定依赖并生成候选作为移交验收。
5. 根据当前 Skill 规范区分两种执行方式，并将“CA 模式生成/维护持久 Procedure（B 产品线；Extension 不生成）”作为独立操作：
   - **确定性执行：** 已有完整且经过验证的持久 Python Procedure，直接调用现有实现，不在每次调用时重新生成。
   - **动态执行：** 本次调用根据 SKILL.md、当前请求和已检索上下文生成临时 Python，再经过正式授权和执行门禁运行；默认不覆盖持久 procedure.py。
   - **Procedure 晋级：** 用户明确要求固化时，单独生成持久 procedure.py 和必要测试，审查、批准并验证通过后，后续调用才可走确定性路径。
6. Agent 文件读写和原生命令遵循 DSH 权限。正式 Skill 执行和 Runtime 验证遵循 SR-006 的 Host 入口、授权与隔离。
7. Agent 报告实际修改文件、执行模式、实际运行的检查、结果和未验证事项；Studio 从同一个 Workspace 观察变更。

CA 模式不应先引入复杂的决策模型或第二种图形语言。先把 SKILL.md、Procedure 源码和作者工作流做好；更高层的决策抽象以后由上游 Skill / Runtime 设计决定。

### 2.3 VS Code Desktop Extension：源码优先与 DSH Chat

1. 用户在 VS Code Desktop 中打开 Workspace，选择 SKILL / Reference / Schema 等文件。
2. 文件默认以 Text Editor 打开；只有用户主动点击编辑器右上角 Preview 操作时才打开预览。
3. Markdown 优先使用 VS Code 官方 Markdown Preview；需要并排比较时使用 VS Code 原生 Preview to Side。
4. 领域专用视图通过可选 Custom Editor 注册，并由 VS Code 的 Reopen Editor With 选择；不强制双栏、不增加第三栏、不自建 IDE 布局管理器。
5. 真实 DSH Web UI 通过 VS Code Secondary Side Bar 中的 DSH Chat View 承载；扩展只负责 Host / Adapter / 主题和连接生命周期，不重写 Chat。
6. DSH Chat 已连接时 iframe 占满 View；连接中和失败状态在内容区域内按需展示。扩展不保留重复的连接状态 Header 或常驻工具按钮。
7. 官方 Copilot Chat 的单独隐藏不能通过 DSH 扩展的 `contributes.views[].visibility` 控制；该属性只适用于本扩展自己的 View。若 VS Code 没有公开稳定的单 View 隐藏 API，用户通过原生 View 菜单一次性隐藏官方 Chat，VS Code 负责持久化布局；不禁用 Copilot、不 Patch Workbench。

VS Code Desktop 的预览和 DSH Chat 交互分别由 [F03.04](../FD/F03%20Preview%20%26%20Inspector.md) 与 [F00.05](../FD/F00%20DSH%20Platform%20Integration.md) 定义；下一轮实施任务见 [Issue #15](https://github.com/odango-chan/dsh-skill-studio/issues/15) 和 [Issue #16](https://github.com/odango-chan/dsh-skill-studio/issues/16)。

### 2.4 VS Code Extension Suite（A）：独立浏览与语言能力

1. 用户在 VS Code 中打开普通 Workspace，无需启动 DSH。
2. 单独安装 Package Explorer，即可从独立 Activity Bar 浏览 Skills 与 Project Dependencies；其视图和公共 API 保持只读。
3. 选择文件后交给 VS Code 中央原生编辑器打开；Package Explorer 不创建第二套编辑器或文件树。
4. 安装 Skill Python 后，获得 Python DSL 语义服务、Schema/OpenAPI 原始内容导入和 Project Dependency Service；该 Extension 通过 extensionDependencies 依赖 Package Explorer。
5. SKILL Studio Pack 只组合安装两个 Extension，不增加第三个运行时服务。
6. Procedure 仍由用户或 B 产品线的 CA 模式维护；A 的两个 Extension 不生成或修改 Procedure。

A 产品线的职责、公共 API、Dependency 契约和 Demo Gate 以 [总体架构](../architecture/总体架构.md)、[Package Explorer 设计](../architecture/package-explorer-extension.md)、[Skill Python 设计](../architecture/skill-python-extension.md) 和 [F07](../FD/F07%20Package%20%26%20Dependency%20Lifecycle.md) 为准。

## 3. 功能架构

### 3.1 平台层：复用 DSH

| DSH 原生能力 | Studio 的使用方式 | 不重复建设 |
|---|---|---|
| Cordis Plugin / Bundle / Host / Client | 安装、启用、卸载 Studio | 插件管理器和生命周期框架 |
| Session / Context / Agent Preset | CA 模式、当前会话上下文 | Agent Loop、Chat、Preset Registry |
| Workspace / File Remotes / Host FS | Skill 发现、文件读取和保存 | 第二套文件系统或 Workspace |
| File / Terminal / Skill tools | CA Agent 的源码修改、检查和测试 | 自有文件 Patch 协议和终端执行器 |
| Permission / Approval / Native feedback | 文件写入和执行授权、工具结果展示 | 第二套权限与审批界面 |
| Shiki / Markdown renderer / code display | 代码高亮、Markdown 展示和相关渲染（[Shiki 实现](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/client/ui-primitives/src/markdown/highlight.ts)） | 不自研高亮引擎；Shiki 不是完整 Source Editor |
| LSP Agent tools | Agent 代码导航辅助 | 不把 Agent LSP 工具误认为 Editor LSP |
| DSH LSP packages | @deepseek-ai/dsh-lsp、@deepseek-ai/dsh-lsp-stdio、@deepseek-ai/dsh-tool-lsp；Agent 可用 Definition / References / Implementation / Hover（[LSP 子系统](https://github.com/deepseek-ai/deepseek-harness/tree/main/packages/lsp)） | 不能据此声称 Editor 已有 Python 补全、诊断或编辑器 LSP 客户端 |

### 3.2 Studio 产品层：自己负责的能力

| 功能域 | 职责 | 交付范围 |
|---|---|---|
| F01 DSH Workspace & Skill Navigator | DSH Workspace 绑定、Skill 发现、Session 文件树、文件导航 | 当前只读 POC；不是独立 Package Explorer |
| Package Explorer（基础 Extension） | 旧 Package Explorer 的只读 Skills / Dependencies 视图和资源导航 | 不迁移写操作、Importer 或 Dependency lifecycle 到基础扩展 |
| Skill Python（功能 Extension） | Python DSL 语言服务、Python Preview、Schema 原始内容导入、首期 Dependency Service | 重新实现为 Python 语言功能与 Project 级 Dependency 写实现；不复制旧 YAML LSP，不生成 Procedure / Python 消费资源 |
| F02 Source Workbench | 多文件源码编辑、保存、dirty state、Undo/Redo、版本和冲突处理 | 首个完整产品版本核心 |
| F03 Preview & Inspector | 跟随当前 Source 的 Markdown / 文档预览和只读结构视图 | DSH Web 使用官方 Document Preview；VS Code Desktop 源码优先、按需预览 |
| F04 CA Mode Authoring System | 少量提示词需求理解、公共知识、专用 Prompt / Tools、SKILL.md 生成、动态 Python、确定性 Procedure、验证修复 | 复用 DSH Agent Preset，不自建 Agent Loop；详见 F04 |
| F05 Language Services | Python DSL 语义高亮、补全/跳转/诊断、Skill-aware 提示、Python Preview | 由独立 Skill Python Extension 提供；复用 VS Code Python 支持 |
| F06 Diagnostics & Testing | 展示语言诊断、ruff、pytest 和 Runtime 结果 | 区分来源、状态、版本和证据 |
| F07 Package & Dependency Lifecycle | Dependency 声明/Lock/Snapshot 读取与完整性、Import 入口、Schema 原始内容导入、首期 Dependency Service | 首期由 Skill Python Extension 实现；Package Explorer 只读展示并提供 API；Procedure 由用户/CA 模式负责；ZIP/模板/示例 DEFERRED |
| F08 Execution Explorer | 只读显示真实 Runtime Trace、Verdict、Outcome、Receipt 和 Evidence | 后续功能，依赖 Runtime 记录契约 |

### 3.3 CA 模式：作者能力，而不是 Studio 文件管理器

CA 模式的责任：

- 理解当前 Skill 及其相关文件。
- 遵循现有目录和命名约定，避免重复创建 Skill。
- 选择确定性执行或动态生成/优化路径。
- 修改 SKILL.md、Procedure 和必要资源。
- 复用已有 Capability / Schema / 工具契约，不复制或臆造。
- 使用 DSH 原生文件、终端、Skill、权限工具。
- 在用户授权范围内运行检查，并如实报告证据。

CA 模式不拥有：

- Studio 文件浏览 UI 和编辑器缓冲区。
- 自有 Agent Loop、会话系统或权限审批。
- 独立 Diff Patch / Change Set / History 服务。
- CA Runtime、Compiler、Provider 或 Capability 契约。
- 任意 Python 的安全沙箱保证。

### 3.4 CA 模式功能设计

CA 模式不是一个 Prompt，而是由公共知识、专用提示词、语义工具和作者流程共同组成的能力系统。

CA 作者流程按 F04.01～F04.05 展开，各项行为及验收见 [F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)。

## 4. 页面与交互结构

### 4.1 DSH Web / Cordis Client（B）

**该宿主的主编辑区使用 DSH 原生 Dock 双 Pane：左侧 Source，右侧官方 Document Preview。** 这是 DSH Web / Cordis Client 的布局，不推广为所有宿主的全局规则。

| 区域 | 内容 | 归属 |
|---|---|---|
| DSH Explorer / Studio 导航侧栏 | Workspace、Skills、Package 文件树、文件选择和导航 | DSH 原生导航/插件扩展区 |
| 主编辑区左 Pane | 当前文件 Source；唯一可编辑真源 | SKILL Studio |
| 主编辑区右 Pane | 跟随 Source 的官方 Document Preview / Inspector；只读派生视图 | DSH / SKILL Studio |
| DSH 原生 Chat 侧栏 | CA 模式 Agent 会话、工具调用、权限审批和结果 | DSH |

- 保持 Source + Preview 两个 Pane，不增加第三个 Studio 编辑栏。
- Workspace Explorer 和 CA Agent Chat 使用 DSH 原生侧栏/导航能力。
- 不恢复 AI Workbench / Console 模式切换，不增加第二个 Agent 面板。
- Preview 只跟随 Source，不拥有独立编辑状态或第二份源码。

### 4.2 VS Code Desktop Extension（B）

- 默认打开 VS Code 原生 Text Editor，不自动打开 Preview，也不自动创建第二个 Editor Group。
- Markdown / SKILL.md 使用 VS Code 内置 Markdown Preview；通过编辑器标题栏原生操作按需打开，适用时使用 Preview to Side。
- 领域专用视图只有在明确有价值时才注册可选 Custom Editor，并由 VS Code Reopen Editor With 选择。
- DSH Chat 使用 Secondary Side Bar；连接成功后真实 DSH UI 占满 View，连接状态只在内容区域按需展示。
- 不强制双栏、不增加第三栏、不自建标签栏、Editor Group 或布局管理器。
- 官方 Chat 的隐藏遵循 VS Code 支持的用户布局能力；不修改其他扩展的 View，不禁用 Copilot 全功能。

### 4.3 VS Code Extension Suite（A）

- Package Explorer 使用独立 Activity Bar View Container；VS Code 原生 Files Explorer 保留。
- Skills / Dependencies 通过只读语义视图展示；文件在 VS Code 中央原生编辑器打开。
- Skill Python 通过 VS Code 原生语言服务与 Commands / Menus 提供功能；不建立 DSH 专属 UI。
- Pack 只组合安装两个 Extension，不增加第三个运行时服务。

### 4.4 跨宿主共同原则

- Source 是唯一可编辑真源；Preview 是只读派生视图。
- 未保存内容必须在预览中正确体现；切换文件、Session 或编辑器时保护用户内容。
- 领域自定义预览必须有明确价值，不为格式统一而重复建设通用框架。
- 宿主的布局和预览 API 必须分别使用，不把 DSH Document Preview 与 VS Code Markdown Preview 混为一谈。

## 5. Skill 与文件模型

Studio 管理的是 Workspace 中真实存在的 Skill 目录，不是自有数据库里的虚拟副本。

原则：

1. SKILL.md 是面向 Agent 的 Skill 说明和作者入口。
2. Python Procedure、选择规则、契约和测试文件遵循当前 CA Skill / Runtime 权威规范；Studio 不另行定义语义。
3. scripts/lib/、scripts/tools/、tests/、evals/、references/、assets/ 等目录按实际需要创建，不生成空占位目录。
4. 不强制 skill-project.yaml、skill.lock.yaml、lib/、output/ 或其他旧 Package/Compiler 清单。
5. Skill ID、frontmatter、入口文件和可选目录必须与当前被接受的上游规范一致；规范未冻结的字段不得由 Studio 自行猜测。
6. 示例、测试夹具、生成输出和正式 Skill 源码分离；不得将生成文件自动写入用户未指定的位置。

## 6. 数据流与权威边界

~~~text
DSH Session / Workspace
        │
        ├── DSH Native Agent + CA Mode Preset
        │       └── ca-skill-author instructions
        │               └── DSH native file / terminal / permission tools
        │
        └── SKILL Studio Plugin
                ├── Skill Explorer
                ├── Source Editor ───────┐
                ├── Preview / Inspector  │ same Workspace files
                ├── Language Services    │
                └── Diagnostics / Tests ┘
                         │
                         └── CA Runtime (when available)
                               └── actual Run / Trace / Evidence
~~~

权威归属：

| 对象 | 权威方 |
|---|---|
| Agent / Session / Workspace / Permission / Plugin lifecycle | DSH |
| Skill 文件、作者体验、浏览和编辑界面 | Workspace 源码 + SKILL Studio |
| CA Mode 的作者规则 | 当前 CA Skill authoring 规范与随包 Skill |
| Procedure 执行语义和真实运行记录 | ca-runtime-next |
| Capability、Schema、Owner / Provider 实现 | 对应权威仓库和发布包 |
| Editor 语言语义 | Python / Markdown 标准工具链及上游 Skill 规范 |

Studio 只能展示实际可获得的事实；模型陈述、LSP 无错误、pytest PASS 和 Runtime Run 成功是不同证据等级，不得混为一谈。

## 7. 分阶段优先级

| 阶段 | 范围 | 完成标志 |
|---|---|---|
| P0-A · 已有 POC | DSH Bundle、CA Preset、Workspace Skill 发现和只读浏览、Pages 静态预览 | 当前 main 已有证据；不等于完整产品 |
| P0-B · 完整工作区 | 文件树、多文件 Source Editor、保存、dirty state、版本冲突；DSH Web 原生双 Pane Preview；VS Code Desktop 源码优先、按需 Preview | 用户能稳定浏览和编辑一个真实 Skill |
| P0-C · CA 创作闭环 | 少量提示词生成规范 SKILL.md；知识 / Prompt / Tools 检索；动态与确定性 Python 路径；CA 模式维护 Procedure、验证和晋级（B 产品线） | 真实模型下完成从简短需求到可用 Skill 的端到端闭环；SR-009 / SR-010 |
| P1 · 语言与验证 | Python LSP、格式化/诊断、ruff、pytest、Skill-aware 导航 | 源码与测试结果可定位、可复现 |
| P1 · Package Lifecycle | 模板、目录/ZIP 导入导出、冲突和资源完整性 | Skill 可在 Workspace 之间搬运 |
| P1 · 在线持久化 | Hosted DSH Web、服务端 Workspace、备份、重启恢复、升级/回滚 | 完整在线版而非静态预览 |
| P2 · Execution Explorer | 真实 Runtime Trace、调用树、Verdict / Outcome / Evidence 和多 Run 对比 | 只读展示真实记录；无记录时不造图 |

优先把 P0-B 和 P0-C 做成可见、可用的产品；不要因为 P2 的流程可视化而拖慢文件浏览和源码编辑。

## 8. 需要上游先统一的设计输入

- 当前 CA Skill / Runtime 对 when、contract、Procedure、Check 的最终作者约定必须以中央接受的规范为准；Studio 不自行创造第二套。
- 当前 ca-runtime-next README / ADR 与 POC 随包 ca-skill-author 对 Check 装饰器的描述存在差异。进入详细语法设计前先统一上游规则，Studio 只消费，不擅自决定。
- DSH POC 已使用 workspaceFiles.list/read，但编辑器写入、重命名、删除、dirty-buffer 冲突需要进一步验证 DSH 原生 Host API。
- DSH dsh-tool-lsp 是 Agent 代码导航工具（Definition、References、Implementation、Hover）；Shiki 只负责高亮，不是编辑器。Editor 需要独立确认 Python LSP 客户端、Host 进程和 Browser Worker 的部署方式。
- Hosted DSH Web 与 Pages 静态预览是两种部署形态，不能混为一项验收。

## 9. 需求与历史能力映射

| 新功能域 | 主要继承的旧能力 | 旧能力不再继承的部分 |
|---|---|---|
| F01 DSH Workspace & Skill Navigator | DSH Session Workspace 文件树、Skill 发现和多文件导航 | 不承接独立 Package Explorer 的 Skills/Dependencies/Build Artifacts 语义视图 |
| F02 Source Workbench | Source 编辑、保存、Undo/Redo、文件身份和冲突保护 | 旧 YAML Patch Editor |
| F03 Preview & Inspector | Markdown / 右侧 Preview、只读 Source 投影 | D1–D4 图形写入 |
| F04 CA Mode Authoring System | AI Authoring、少量提示词理解、知识检索、SKILL.md / Python 生成、验证报告 | 自建 Agent Loop、Change Set / Diff Patch / Proposal History UI |
| F05 Language Services（Skill Python） | Python DSL 语义高亮、跳转、补全、诊断、虚拟 Python Preview | 旧 CA-SL v1alpha5 YAML 语义实现 |
| F06 Diagnostics & Testing | Problems、Test Explorer、证据分层 | Compiler 专属 Check/Build 面板 |
| F07 Package & Dependency Lifecycle | 旧 Dependency 声明/Lock/Snapshot 读取、Schema 原始内容导入；Skill Python 首期 Dependency Service | 旧 Interface Package / Compiler lock 管理；ZIP/模板/示例延期（DEFERRED）；不生成 Python / Procedure |
| F08 Execution Explorer | 旧 Procedure 视图的导航与可视化经验 | YAML DAG 假定和图形修改能力 |

## 10. 修订记录

| 日期 | 版本 | 修订者 | 修改 | 原因 |
|---|---|---|---|---|
| 2026-12-03 | 0.1.0 | GPT-6.2 | 定义产品边界、功能域、页面结构、CA Mode 工作流和分阶段路线图 | 将旧 Demo 的已实现能力按新 DSH 产品重新组织 |
| 2026-12-03 | 0.2.0 | Codex | 回填 CA Mode 工作流、IR-008 与执行模式修订 | 对齐当前产品重组设计与 FD |
| 2026-12-03 | 0.2.1 | Codex | 对齐工作流的 DSH 与 Runtime 权限 | 明确正式执行入口 (PR #6) |
| 2026-12-03 | 0.2.2 | Codex | 补充导入与跨模型移交流程 | 支持跨模型交付和资料导入 |
| 2026-12-03 | 0.2.3 | Codex | 按一级功能回链对应设计 | 与功能树编号及名称一致 |

| 2026-12-08 | 0.2.4 | GPT-6.2 | 补充分宿主预览策略与 VS Code DSH Chat 布局边界 | 避免把 DSH Web 双 Pane 规则错误推广到 VS Code Desktop | F00.05、F03.04；Issue #15、#16 |
| 2026-12-09 | 0.2.4 | DeepSeek Harness | §1 边界、§3.2/§4 表、§9 映射 | 补充两 Extension 无 DSH 运行时依赖、Procedure 不由 Extension 生成；Skill Python 行改为 Python DSL 语言服务 / Python Preview / Schema 原始内容导入 / 首期 Dependency Service；F07 行删除 Procedure 作者职责并改 Bundle/依赖生命周期表述；Schema→Python DEFERRED | PR #24 第二轮架构整改 R08 |


| 2026-12-10 | 0.2.5 | GPT-6.2 | 全文 | 合并 A/B 双产品线边界、宿主差异和 Package Explorer 优先的重构顺序 | 归档前统一设计基线 | PR #17、#24；skill-studio-next |
