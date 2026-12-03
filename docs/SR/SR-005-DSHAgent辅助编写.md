# SR-005：DSH Agent 辅助编写

> 版本：0.1.7 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-001、IR-004 · 设计依据：总体架构 §5  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)、[F00 DSH Platform Integration](../FD/F00%20DSH%20Platform%20Integration.md)。

## 目标

在 Studio 打开的 Skill 上复用 DSH 原生 Agent 会话，用户可用自然语言修改 Workspace 中的同一份源码。

## 范围

- Studio 向 DSH 会话提供已选 Workspace 与相对 Skill 路径，支持从源码回到对应会话。
- Agent 使用 DSH 原生文件工具读取和修改 Skill。Studio Profile 采用 DSH 原生 `workspace-write` 与 `ask`，复用 `fs-sandbox`，启用默认关闭的 `fs-observation-policy`。不为 Studio 增配可写根。已有文件先读再改，版本过期时由 DSH 拒绝。Studio 工作流只定位到绑定 Workspace 内的 Skill 相对路径。
- 用户通过 DSH 原生工具调用、会话历史和已提供的 Review/Diff 反馈查看实际改动。权限提示及其时机以 DSH 策略为准。多文件工具的部分成功或未知结果按 DSH 原生反馈呈现。
- Studio 编辑器按 SR-002 观察同一来源文件，更新干净缓冲区并保护未保存内容。
- Agent 可读取 SR-010 提供的 CA 知识检索和语义工具结果；真实静态检查、测试和执行结果由 SR-006 提供。
- 本 SR 只定义 DSH Agent / Session / Workspace / File Tools / Permission / 原生反馈的集成边界。少量提示词生成 Skill、动态/确定性执行、Prompt Library 和知识工具的功能行为分别由 IR-008、F04、SR-009 / SR-010 定义。

## 边界

Studio 复用 DSH 的会话、文件工具、审批和改动反馈。原生工具是否逐文件提供 Diff、一次调用是否部分成功，以及如何审阅，以固定版本实际行为为准。DSH 的 `workspace-write` 还允许平台临时目录；路径限制针对已挂载后端的写操作。读权限和用户显式调整 DSH 会话权限继续由 Harness 管理。POC 在固定权限下验证实际行为。Studio 的手工编辑入口和保存冲突处理归 SR-002，Execution Explorer 只读，执行授权归 SR-006。

## 验收条件

- AC-005-01：Agent 能读取 Studio 当前打开的真实 Skill Package，Studio 和 DSH 共享已验证的 Workspace 根。
- AC-005-02：Agent 能通过 DSH 原生文件工具修改 Skill 源码，原生会话有对应的工具调用和结果。
- AC-005-03：需要审批时可在 DSH 原生 UI 授权或拒绝。以既不在 Workspace 内、也不在平台临时目录内的本地路径验证写入拒绝，测试过程中不授予提权。已读后被外部修改的文件应返回 `FS_STALE_VERSION`。
- AC-005-04：用户能查看 DSH 原生改动反馈；对失败或部分完成，文件和反馈反映实际结果。
- AC-005-05：编辑器观察 Agent 保存并刷新。同一文件有未保存修改时，保留用户缓冲区并显示冲突。
- AC-005-06：Agent 可基于可用的实际诊断或验收结果继续编辑；模型陈述不会被显示为工具或 Runtime 的验收结果。

## 依赖

SR-001 DSH Plugin Host/Client、SR-002 Workspace/Source 编辑，以及固定版本 [DSH 文件工具](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/fs/tool-fs/README.md) 、[DSH 文件沙箱](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/fs/fs-sandbox/README.md) 和 [DSH Web 权限提示](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/docs/user/guide/index.md)。

## POC 证据（Preset 已注册，真实作者闭环未验收）

- PR [#4](https://github.com/odango-chan/dsh-skill-studio/pull/4) / [#5](https://github.com/odango-chan/dsh-skill-studio/pull/5) 已将 CA 模式 Agent Preset 和随包 ca-skill-author Skill 放入 DSH Bundle。
- Native DSH Profile smoke 在 Settings → Agent presets 中确认 CA 模式可见；Preset 使用 DSH 原生 file、terminal、Skill 和 permission tools，不建立第二个 Agent Loop。
- 随包 ca-skill-author 的 POC 提示词将生成或优化持久 scripts/procedure.py 称为“动态”；实施前须按 [F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md) 更正。Preset 注册 smoke 只验证打包和注册。
- 当前 smoke 不使用真实模型凭据，也没有证明 Agent 对用户 Workspace 进行真实多文件修改、审批拒绝、文件版本冲突或编辑器 dirty-buffer 同步。上述 AC 仍 NOT_RUN。
- PR 最终 Head workflow [#47063200785](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47063200785) SUCCESS。

## 证据
设计 Issue：#1；实现 PR：#4、#5；Preset 注册 POC 局部 PASS；真实模型驱动作者闭环未验收，SR 状态仍 DRAFT。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 DSH Agent + Change Set 需求 | Agent 与编辑器职责分离 | IR-001、IR-004；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | Host 文件服务、AC | 规定提案、应用、恢复、Undo 与 Agent 工具约束 | 保护 canonical Workspace 写入 | PR #2；P1-02 |
| 2026-12-02 | 0.1.2 | Codex | 全文 | 改用 DSH 原生文件工具、权限和改动反馈 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
| 2026-12-02 | 0.1.3 | Codex | 范围、边界、AC | 明确原生权限模式、默认选项和验收路径 | 与固定 DSH 版本的实际写权限一致 | PR #2 |
| 2026-12-03 | 0.1.4 | GPT-6.2 | POC 证据 | 回填 CA Mode Preset / ca-skill-author 打包和 native smoke 证据 | 区分 Preset 注册与真实模型驱动改写 | PR #4、#5；Run #47063200785 |
| 2026-12-03 | 0.1.5 | GPT-6.2 | 范围、依赖 | 将 DSH 宿主集成与 CA 作者功能设计分离，回链 IR-008 / SR-009 / SR-010 | 防止 SR-005 同时承担 Agent 宿主和完整作者引擎设计 | FD-001～FD-009 |
| 2026-12-03 | 0.1.6 | Codex | POC 证据 | 标记旧 Prompt 的动态语义偏差 | 防止将注册证据误作动态执行验收 | PR #6 |
| 2026-12-03 | 0.1.7 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
