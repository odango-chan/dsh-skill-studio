# SR-005：DSH Agent 辅助编写与 Change Set

> 版本：0.1.0 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-001、IR-004 · 设计依据：总体架构 §5  
> 目标仓：odango-chan/dsh-skill-studio

## 目标
复用 DSH Agent 完成 Skill 理解、生成、修改和迭代；Studio 负责专业源码编辑与变更审阅。

## 范围
- Agent 可读取当前 Workspace、Skill 文件和项目诊断。
- 通过 CA 专用工具检索已发布 Capability/Schema/示例（以实际可用连接为准）。
- Agent 可提出多文件变更，包括新建、修改和删除。
- Change Set 展示 Diff、文件版本、来源和说明。
- 用户可 Review、Apply、Undo；Apply 前执行源版本校验。
- Agent 可根据实际诊断/测试结果迭代修复。

## 非目标
不实现通用 Agent Loop 或自有 Session 管理；不允许 Agent 绕过 Change Set 直接写入 canonical workspace；不让模型自行宣称 Compiler/Runtime/Test PASS；不把 Agent 输出当成可信执行证据。

## 验收条件
- AC-005-01：Agent 能读取一个真实 Skill Package 并说明文件/入口/依赖。
- AC-005-02：Agent 能提出跨多个文件的 Change Set，且每项变更有 Diff。
- AC-005-03：Workspace 在提案后被外部修改时，Apply 检测版本冲突并拒绝覆盖。
- AC-005-04：Apply 后可 Undo，且恢复到精确原始内容。
- AC-005-05：Agent 可读取实际 LSP/pytest/Runtime 诊断并基于诊断提出下一轮变更。
- AC-005-06：模型输出不作为测试、Runtime Outcome 或 Evidence 的权威来源。

## 依赖
SR-001 DSH Plugin Host/Client；SR-002 Workspace/Source 编辑；DSH Agent Tool Approval 与 Workspace API。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 DSH Agent + Change Set 需求 | Agent 与编辑器职责分离 | IR-001、IR-004；Issue #1 |
