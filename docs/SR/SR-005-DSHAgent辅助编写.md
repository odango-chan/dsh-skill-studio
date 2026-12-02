# SR-005：DSH Agent 辅助编写

> 版本：0.1.2 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-001、IR-004 · 设计依据：总体架构 §5  
> 目标仓：odango-chan/dsh-skill-studio

## 目标

在 Studio 打开的 Skill 上复用 DSH 原生 Agent 会话，用户可用自然语言修改 Workspace 中的同一份源码。

## 范围

- Studio 向 DSH 会话提供已选 Workspace 与相对 Skill 路径，支持从源码回到对应会话。
- Agent 使用 DSH 原生文件工具读取和修改 Skill。由固定 DSH Profile 的原生权限策略约束可用工具、目录范围和审批。首期验证原生文件工具的写入权限和拒绝结果；Studio Profile 启用 DSH 原生 `fs-observation-policy`，现有文件先读再改，版本过期时由 DSH 拒绝。
- 用户通过 DSH 原生工具调用、会话历史和已提供的 Review/Diff 反馈查看实际改动。权限提示及其时机以 DSH 策略为准。多文件工具的部分成功或未知结果按 DSH 原生反馈呈现。
- Studio 编辑器按 SR-002 观察同一来源文件，更新干净缓冲区并保护未保存内容。
- Agent 可读取可用的 CA Capability/Schema/示例与诊断信息；真实测试和执行结果由 SR-006 提供。

## 边界

Studio 复用 DSH 的会话、文件工具、审批和改动反馈。原生工具是否逐文件提供 Diff、一次调用是否部分成功，以及如何审阅，以固定版本实际行为为准。Studio 的手工编辑入口和保存冲突处理归 SR-002，Execution Explorer 只读，执行授权归 SR-006。

## 验收条件

- AC-005-01：Agent 能读取 Studio 当前打开的真实 Skill Package，Studio 和 DSH 共享已验证的 Workspace 根。
- AC-005-02：Agent 能通过 DSH 原生文件工具修改 Skill 源码，原生会话有对应的工具调用和结果。
- AC-005-03：配置需要审批时可在 DSH 原生 UI 授权或拒绝；拒绝及越界操作不改变目标文件；已读后被外部修改的文件应返回 `FS_STALE_VERSION`。
- AC-005-04：用户能查看 DSH 原生改动反馈；对失败或部分完成，文件和反馈反映实际结果。
- AC-005-05：编辑器观察 Agent 保存并刷新。同一文件有未保存修改时，保留用户缓冲区并显示冲突。
- AC-005-06：Agent 可基于可用的实际诊断或验收结果继续编辑；模型陈述不会被显示为工具或 Runtime 的验收结果。

## 依赖

SR-001 DSH Plugin Host/Client、SR-002 Workspace/Source 编辑，以及固定版本 [DSH 文件工具](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/fs/tool-fs/README.md) 和 [DSH Web 权限提示](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/docs/user/guide/index.md)。

## 证据

设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 DSH Agent + Change Set 需求 | Agent 与编辑器职责分离 | IR-001、IR-004；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | Host 文件服务、AC | 规定提案、应用、恢复、Undo 与 Agent 工具约束 | 保护 canonical Workspace 写入 | PR #2；P1-02 |
| 2026-12-02 | 0.1.2 | Codex | 全文 | 改用 DSH 原生文件工具、权限和改动反馈 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
