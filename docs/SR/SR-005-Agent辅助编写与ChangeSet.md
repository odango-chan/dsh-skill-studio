# SR-005：DSH Agent 辅助编写与 Change Set

> 版本：0.1.1 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-001、IR-004 · 设计依据：总体架构 §5  
> 目标仓：odango-chan/dsh-skill-studio

## 目标
复用 DSH Agent 完成 Skill 理解、生成、修改和迭代；Studio 负责专业源码编辑与变更审阅。

## 范围
- Agent 可读取当前 Workspace、Skill 文件和项目诊断。
- 通过 CA 专用工具检索已发布 Capability/Schema/示例（以实际可用连接为准）。
- Agent 可提出多文件变更，包括新建、修改、删除与移动。
- Change Set 展示 Diff、文件版本、来源和说明。
- 用户可 Review、Apply、Undo；Apply 前执行源版本校验。
- Agent 可根据实际诊断/测试结果迭代修复。

## Host 文件服务

Studio 使用专用受控 DSH Web Profile，Studio Agent 初期只暴露显式允许的根内只读工具及提交提案工具。用固定版 `dsh-tool-fs` 配置关闭 `write`、`edit` 和 `applyPatch`，并关闭命令执行、代码执行、子 Agent 委派及可写外部工具。Host 在 Session 启用前检查有效工具范围，未知、无法核验或配置漂移时停用 Studio Agent。模型提交提案只进入 Host 暂存区。Apply/Undo 是绑定用户、Workspace 与提案修订的独立 Host 操作，Agent 工具和审批路径均无此能力。

| 行为 | 文件与状态约束 |
|---|---|
| 提案 | 保存不可变的 review 内容、路径、操作与每个目标预期状态。修改、删除和 move 源记录版本及内容；新建和 move 目标要求不存在。移动同时校验两端。拒绝路径重叠、别名及链接路径。 |
| Apply 前 | 按 Workspace 串行化 Studio 写入，校验授权和用户看到的提案修订，重新校验所有路径、版本和 dirty buffer。冲突返回路径并保留提案，零落盘。 |
| Apply 中 | 持久化记录前像、后像与步骤后再写，逐步以带条件的原子文件操作提交并记录进度。仅全部完成才标记 APPLIED；同一请求 ID 重试返回既有结果。多文件过程中外部读者可能看到中间状态，Studio 在事务中暂停对外提交新修订。 |
| 中断与恢复 | 首先根据实际版本与事务前像/后像识别已完成步骤。失败时只回滚仍匹配事务后像的写入；全部恢复才标记 ROLLED_BACK。状态不明或有外部改动则标记 RECOVERY_REQUIRED，保留外部内容和事务记录，标出受影响路径，恢复前暂停该 Workspace 写入。 |
| Undo | 以完整 Apply 的后像为前提提交一笔逆向事务。任一路径已被用户或外部修改，整体拒绝；事务中断复用 Apply 恢复逻辑。 |

普通编辑保存使用同一 Host 文件服务与版本检查，但由用户直接提交，编辑器缓冲区历史仍由 SR-002 定义。首期只在可提供条件写入和恢复语义的本地持久化 Workspace 启用 Apply。文件后端如果无法验证版本或提供所需语义，停在只读提案阶段。

## 非目标
不实现通用 Agent Loop 或自有 Session 管理；不允许 Agent 绕过 Change Set 直接写入 canonical workspace；不让模型自行宣称 Compiler/Runtime/Test PASS；不把 Agent 输出当成可信执行证据。

## 验收条件
- AC-005-01：Agent 能读取一个真实 Skill Package 并说明文件/入口/依赖。
- AC-005-02：Agent 能提出跨多个文件的 Change Set，且每项变更有 Diff。
- AC-005-03：Workspace 在提案后被外部修改时，Apply 检测版本冲突并拒绝覆盖。
- AC-005-04：Apply 后可 Undo，且恢复到精确原始内容。
- AC-005-05：Agent 可读取实际 LSP/pytest/Runtime 诊断并基于诊断提出下一轮变更。
- AC-005-06：模型输出不作为测试、Runtime Outcome 或 Evidence 的权威来源。

- AC-005-07：有效工具清单中无写入、执行或委派路径；Agent 提案可供审阅，Canonical Workspace 内容保持原样，只有用户确认才进入 Apply。
- AC-005-08：覆盖新建目标已存在、删除源被改、move 任一端冲突和编辑器未保存改动；全部在写入前拒绝。
- AC-005-09：注入多文件写入失败和进程中断，验证完整回滚或 RECOVERY_REQUIRED；验证重试幂等、外部变更保留与 Undo 冲突。

## 依赖
SR-001 DSH Plugin Host/Client；SR-002 Workspace/Source 编辑；固定 DSH Web Profile、Agent 有效工具配置和具备条件操作的 Host 文件后端。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 DSH Agent + Change Set 需求 | Agent 与编辑器职责分离 | IR-001、IR-004；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | Host 文件服务、AC | 规定提案、应用、恢复、Undo 与 Agent 工具约束 | 保护 canonical Workspace 写入 | PR #2；P1-02 |
