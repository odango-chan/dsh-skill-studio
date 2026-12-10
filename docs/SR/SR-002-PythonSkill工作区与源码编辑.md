# SR-002：DSH Client Python Skill Workspace 与 Source-first 编辑

> 版本：0.1.9 · 状态：DRAFT · 创建日期：2026-12-02 · 修订日期：2026-12-09  
> 上游 IR：IR-002 · 设计依据：总体架构 §3；旧 Studio 功能迁移盘点  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F01 DSH Workspace & Skill Navigator](../FD/F01%20DSH%20Workspace%20%26%20Skill%20Navigator.md)、[F02 Source Workbench](../FD/F02%20Source%20Workbench.md)、[F03 Preview & Inspector](../FD/F03%20Preview%20%26%20Inspector.md)、[F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)。

## 目标
为 DSH Client 内的 Python-native Skill 提供真实文件 Workspace 和 Source-first 编辑体验，`SKILL.md` 与 Python 源文件是权威源码。本 SR 只约束 DSH Client（B 产品线），不定义独立 Package Explorer Extension 的行为。

## 范围
- 独立 Package Explorer VS Code Extension 不属于本 SR 范围；其 Activity Bar 入口、只读树、公共 API 与 Import 入口归属由 [Package Explorer 只读设计](../architecture/package-explorer-extension.md) §8 和 [Extension 打包](../architecture/extension-packaging.md) 定义，不依赖 DSH Client。Import 命令本身由 Skill Python 贡献，不是 Library 服务的一部分。
- 编辑 `SKILL.md` 和由 ca-runtime-next / 中央 Skill 契约最终确定的 Python 源文件；本 SR 不冻结 `when.py`、`contract.py`、`procedure.py` 的具体路径。
- 可选目录按需显示：`references/`、`assets/`、`tests/`、`evals/`；其他目录由实际 Package 文件清单显示，不创建无意义空目录。
- 文件创建、重命名、删除、保存、外部变更检测、冲突保护。
- 保留双栏 Source / Preview，Agent 使用侧边栏/原生会话。

## Workspace 与 Skill 发现

首期只绑定同一 DSH Host 执行环境中的一个持久化本地 Workspace。Host 以 Workspace ID 查得并规范化目录，将其作为新建 Studio Agent Session 的 cwd，并核对 DSH 解析的 Session workspace root 与 cwd 都指向该目录。Profile 的工作区绑定与技能发现根一起固定。打开其他 Workspace 使用单独配置的 Profile 和新 Session，避免会话目录变化后继续使用旧的技能发现根。根目录不一致、无法验证或 Session 无权访问时，拒绝操作。文件请求只接收根内相对路径，由 Host 校验包含关系。Studio 发起的编辑、Skill 上下文读取和执行任务都使用这一个根。DSH Agent 的原生权限边界见 SR-005。

当前 DSH Client Plugin 继续通过 DSH `workspace-files` 读取 Session Workspace；Studio Host 校验根内路径。当前递归扫描 Workspace 的实现仅为 POC，不是目标 Skill 发现规则。DSH Client 的 Skill 发现由绑定 Profile 的 filesystem provider 和明确配置的 `.agents/skills` 根负责；该规则只属于 DSH Client，不是独立 Package Explorer 的 Workspace API。编辑器观察文件变更；缓冲区干净时刷新，有未保存修改时保留本地内容并提示磁盘版本变化。Agent 编辑由 SR-005 的 DSH 原生工具处理。

DSH Client 当前发现的 Skill Package 是目录，位于 `.agents/skills/<name>/SKILL.md`；此路径是 DSH Profile 的发现约定，不代表独立 Package Explorer 的通用 Skill root。frontmatter 的 `name` 为唯一 kebab-case 标识并与目录名一致，`description` 为必填说明。受控 Profile 的 filesystem provider 以这个 Workspace 的 `.agents/skills` 作为权威 `customSkillDirs` 根，关闭默认根，避免最近 `.git` 祖先或用户技能覆盖本 Workspace。直接子目录中的有效 `SKILL.md` 进入 DSH 指令目录。DSH 读取 frontmatter 和 Markdown 指令，CA Runtime 使用同一包目录及其最终确定的 Python 入口独立装载。ZIP/目录导入导出不在本 SR 范围；B 产品线后续如需该能力应另立 SR（当前 DEFERRED），不引用 A 产品线的 SR-008；Python 执行信任遵循 SR-006。

## 非目标
不创建空的固定目录；不把 Python Procedure 转换成 YAML；不以 Preview 作为可写真源；ZIP/目录导入导出由 B 产品线后续独立 SR 负责（当前 DEFERRED，不属于本 SR）；不恢复第三栏或 Workbench/Console 模式切换；不定义独立 Package Explorer 的 Activity Bar、资源树、Import 菜单入口或文件 CRUD。

## 验收条件
- AC-002-01：可创建/打开包含 SKILL.md 与 scripts 入口的 Skill Package。
- AC-002-02：可编辑并保存 Python/Markdown 源文件，重开后内容一致。
- AC-002-03：外部修改或版本冲突能被检测，未确认时不覆盖用户修改。
- AC-002-04：DSH Client Source Workbench 与 DSH Host Workspace 实际文件路径一致；由本 SR 授权的 Workspace 文件操作准确反映到源文件系统。该 AC 不约束独立 Package Explorer。

- AC-002-05：Editor 与 Studio Agent 显示同一根内的文件内容。选中其他 Workspace 或 Session 根目录漂移时，Studio 拒绝继续绑定和读写，原 Profile 的包发现根保持一致。
- AC-002-06：带有效 frontmatter 的直接子目录包可被 DSH 发现，嵌套包或缺字段的包不出现在 Studio 的有效包清单，导入后不会触发 Python 执行。
- AC-002-07：编辑后可见未保存状态；缓冲区撤销/重做可验证。Agent 修改后一并验证干净缓冲区刷新、有未保存内容时拒绝静默覆盖。

## 依赖
DSH Workspace/Session、DSH Host 文件后端及 filesystem Skill provider；Python-native Skill 作者语义以 ca-runtime-next 接受的设计为准，后续版本变化须显式评估。独立 Package Explorer 不依赖本 SR 所列的 DSH 服务。

## 与独立 Package Explorer 的边界

本 SR 不定义 Package Explorer。Package Explorer 是独立 TypeScript VS Code Extension，使用独立 Activity Bar View Container，与 VS Code 原生 Files Explorer 并列；资源树只读。两处 Import 入口（Package Explorer 标题菜单 + Skill 包右键菜单）都由 **Skill Python Extension** 用 VS Code 原生 contribution points 贡献，调用同一个 `skillPython.importResource` 命令；Package Explorer 只提供稳定的 View ID 与 `contextValue`，不实现 Importer，也不假定存在 Library Catalog 服务。详见 [Package Explorer 设计](../architecture/package-explorer-extension.md) §8 与 [Extension 打包](../architecture/extension-packaging.md)。

Package Explorer 直接使用 VS Code Workspace API，并自己按 [Studio Dependency 契约](../architecture/dependency-contract.md) 读取 Project / Workspace Folder 级 Dependency 声明、Lock 与不可变 Snapshot（`skillc.project/v0.1`、`skillc.lock/v0.1`、`skillc/snapshot/v1`），不依赖 DSH Client、DSH Core、DSH Session、Workspace Bridge 或本 SR 的 `.agents/skills` Profile 发现约定。Dependency 是 Project 级，不是 Skill 私有依赖；multi-root 时必须显式选择 Project root。

DSH Client 的 `StudioHome`、Source/Preview 继续由 DSH Client 自己负责；它不是 Package Explorer 的组成部分，也不需要与 Package Explorer 建立 IDE Bridge。Procedure 由用户直接编辑工作区，或未来由 B 产品线的 DSH Chat（DSH Web 右侧 Studio/Chat 或 SKILL Studio VS Code 扩展 0.4.0 的 Secondary Side Bar DSH Chat）的 CA 模式生成/修改；两个 Extension 都不生成 Procedure。

## POC 证据（只读范围通过）

- PR [#5](https://github.com/odango-chan/dsh-skill-studio/pull/5) 已合入 Workspace Skill 发现和只读浏览。
- 当前 Client 使用 DSH 原生 workspaceFiles.list 从 Session Workspace 根递归遍历、使用分页 workspaceFiles.read 读取文本；这是当前 POC 行为，不是目标 Skill Root 边界。DSH Profile 的目标 Skill 发现应限制到明确配置的 `.agents/skills` 根；此要求不适用于独立 Package Explorer。
- 已覆盖隐藏目录、.gitignore 忽略目录、大小写变体 skill.md、分页、路径穿越拒绝、跨 Skill 读取隔离、文件版本变化、目录截断和错误传播。
- PR 最终 Head workflow [#47063200785](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47063200785) SUCCESS；main 静态 Pages 预览 [#47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788) SUCCESS。
- 当前 POC 仍只读：没有编辑缓冲区、保存、重命名、删除、dirty state、Undo/Redo 或 Agent 写入同步。因此 AC-002-02、03、04、07 NOT_RUN；AC-002-01、05、06 只有发现/浏览子集证据，不能标记完成。

## 证据
设计 Issue：#1；实现 PR：#5；只读浏览 POC 局部 PASS；SR 状态仍 DRAFT，完整 AC 未验收。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立初始需求与 AC | 新仓初始化 | IR-002、IR-007；Issue #1 |
| 2026-12-02 | 0.1.1 | GPT-6.2（ChatGPT） | 范围、AC | 去除 Package 导入导出与服务端重启持久化验收 | 分别归 SR-008 与 SR-007 | IR-002；SR-007、SR-008 |
| 2026-12-02 | 0.1.2 | Codex | Workspace、范围、AC | 锁定同根读写与包发现规则，补齐编辑历史 | 明确 DSH 与 Runtime 双路径 | PR #2；P1-02、P1-04、P2-07 |
| 2026-12-02 | 0.1.3 | Codex | Workspace、AC | 区分手工保存与 Agent 的 DSH 原生编辑 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
| 2026-12-02 | 0.1.4 | Codex | Workspace、AC | 将工作区绑定与 Profile 技能发现配置对齐 | 防止切换会话后继续发现上一个 Workspace 的 Skill | PR #2 |
| 2026-12-03 | 0.1.5 | GPT-6.2 | POC 证据 | 回填 Workspace Skill 发现和只读浏览的实现范围，明确编辑未实现 | 区分浏览 POC 与 Source Editor 验收 | PR #5；Run #47063200785 |
| 2026-12-03 | 0.1.6 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
| 2026-12-09 | 0.1.8 | DeepSeek Harness | 范围、Package Explorer 边界、修订记录 | 保持 B 产品线范围；Import 入口改由 Skill Python 贡献并指向 package-explorer-extension.md §8 / extension-packaging.md；明确 Package Explorer 自行读取 Project 级 Dependency 契约、不依赖 DSH；补 Procedure 责任 | PR #24 第二轮评审 R08 |
| 2026-12-09 | 0.1.9 | DeepSeek Harness | 范围、非目标 | 明确 ZIP/目录导入导出不属于 B 的 SR-002，也不引用 A 的 SR-008；B 后续另立 SR（DEFERRED） | PR #24 第二轮独立复核 M5 |
