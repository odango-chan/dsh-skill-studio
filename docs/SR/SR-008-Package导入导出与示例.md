# SR-008 — Skill Package 导入、导出与 Library 资源导入

> 状态：DRAFT · 修订日期：2026-12-09
> 功能设计：[F07 Package Lifecycle](../FD/F07%20Package%20Lifecycle.md)
> 总体设计：[Package Explorer 独立 VS Code Extension](../architecture/package-explorer-extension.md)

## 目标

为独立 TypeScript Package Explorer 提供安全、可预览、可恢复的 Skill Package 创建、导入、导出和 Library 资源导入能力。Package Explorer 不依赖 DSH Client、DSH Core、DSH Session、Profile 或 Workspace Bridge。

## Package 形态

- 安装后的 Skill Package 是 Workspace 中的目录；ZIP 只是导入/导出的传输格式。
- Demo 使用用户显式配置的 Skill root，不假设 DSH 专用的 .agents/skills 路径，也不递归扫描整个 Workspace。
- 根目录必须有 SKILL.md；frontmatter 的 name / description 必填，name 与目录名一致。
- 建议的 Procedure 入口为 scripts/procedure.py。该路径有 ca-runtime-next PR #9 的历史目录证据，但 PR #9 使用旧作者 API 且已关闭未合并；新路径仍需 ca-runtime-next / 中央 Skill Package 契约正式接受。
- 新版作者语法以 ca-runtime-next PR #16 的 Draft 候选为准；PR #15 是不同的运行时实现原型。不得混用 @node(entry=True) / bind= 原型语法与 PR #16 AST 赋值捕获语法。
- 不要求新包包含 scripts/contract.py、scripts/when.py 或 procedure.pyi；当前 v0.1 设计未规定这些文件。
- 不在本 SR 中引入新的 Package Manifest、语义版本字段或依赖 Lock。

建议的 Demo 目录：

    <configured-skill-root>/
    └── <skill-name>/
        ├── SKILL.md
        ├── schemas/
        ├── references/
        ├── scripts/
        │   └── procedure.py
        └── tests/

## Package Explorer 交互边界

- Package Explorer 是独立 VS Code Extension，使用独立 Activity Bar View Container。
- VS Code 原生 Files Explorer 保留；两者展示同一 Workspace 的真实文件。
- Package Explorer 资源树只读，不提供任意文件/目录新增、删除、重命名、移动。
- 文件仍可通过中央原生编辑器打开、编辑和保存。
- Package-level 模板创建、Library 导入、Schema 导入和 Procedure 生成属于受控领域操作，不开放通用文件 CRUD。
- Library 导入同时从 Package Explorer 顶部菜单和 Skill Package 右键菜单进入，复用同一个导入流程。

## Library 资源导入

首版可从显式配置的本地 Library roots 选择资源。资源类型包括 Schema Bundle、OpenAPI source、Capability/Callable contract package、References、Skill Template 和 Example。

导入流程：
1. 选择资源并检查来源、资源类型、版本/内容摘要和文件清单。
2. 选择目标 Skill；从 Skill 右键菜单进入时自动选中目标。
3. 选择资源类型允许的目标目录，例如 schemas/ 或 references/。
4. 预览所有文件、相对引用、冲突和预计写入。
5. 对冲突明确选择取消、跳过相同内容，或确认替换完整资源集；禁止静默覆盖。
6. 在临时区完成路径、Schema 引用和内容校验。
7. 以完整 package-level 操作发布；失败时原包保持不变。

导入 Capability/Callable 契约文件不等于获得 Runtime Grant、Owner 信任或执行权限。复制进 Skill 的 Schema/Reference 是包内资源，不自动成为外部 Dependency Package。

## Schema 导入

- 支持 OpenAPI 3.x YAML/JSON 与 JSON Schema YAML/JSON。
- 保留原始文件、相对路径和本地 $ref 关系。
- 不在首版联网获取远程引用。
- 缺失、循环、歧义、越界或不支持的引用应给出源位置诊断。
- 导入前预览源文件、引用闭包、目标路径和冲突。
- 所有文件先暂存并验证，禁止部分写入。

## Schema → Python Procedure 生成

生成过程必须区分：
- Schema 提供请求/响应字段、类型、必填约束和操作结构；
- Capability/Callable/Predicate 权威目录提供规范身份、参数、输出、Effect 和 Guarantee；
- SKILL.md / References 提供业务意图、顺序、分支和失败/UNKNOWN 语义。

Schema 不能单独推导业务 Procedure，也不能推断一个 OpenAPI operation 就等于某个 Capability。没有权威绑定时生成 TODO 诊断，不得虚构 Capability ID、参数映射或可执行调用。

生成目标：
- proposed fixed path: scripts/procedure.py；
- 采用 ca-runtime-next PR #16 的 top-level @node、inferred entry、ctx.use AST assignment capture、canonical Predicate references、if/elif/else、ctx.next 和 terminal outcome 候选语法；
- 16 Node MAS Create / 15 Capability-call Fake Host fixture 作为结构/数据流验收样例；
- 不自动运行生成代码，不声称真实 Owner/Provider 或 E2E PASS。

## 导入导出安全

- 目录是安装形态；ZIP 只是传输形态。
- ZIP 仅接受一个明确根 Skill Package，根 SKILL.md 或单一 wrapper 目录必须无歧义。
- 拒绝路径穿越、绝对路径、越界 symlink、重复规范化路径、特殊文件、大小/文件数超限和不安全压缩比。
- 不自动解压到任意位置；目标只能在显式 Skill root 下。
- 替换已有包前预览差异和冲突，并在安全 staging 后提交。
- 首版导入不执行 Python、不运行 tests、不安装第三方依赖。
- 完整 ZIP export/import 和跨 Workspace 搬运可在 Demo 验证后，随旧 YAML Package Explorer 功能移植阶段验收。

## 验收条件

- Library 可从标题菜单和 Skill Package 右键菜单进入同一工作流。
- 只读树不暴露文件/目录 CRUD；原生编辑器仍可编辑和保存。
- 有效目录/ZIP 可预览并正确导入；歧义根和不安全路径 fail closed。
- Schema 导入保留相对引用，缺失或越界引用产生诊断且无部分写入。
- Procedure 生成符合 PR #16 候选语法；未知 Capability/Predicate 保留为 TODO。
- MAS fixture 检查 Node 顺序、规范 Capability 引用、参数映射、分支/跳转和跨 Node 数据引用。
- 不执行生成代码，不伪造 Runtime、Owner、Provider 或 E2E 证据。

