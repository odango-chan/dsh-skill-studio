# SR 总索引

> 版本：0.1.3 · 状态：DRAFT · 更新日期：2026-12-02

SR 是需求范围、责任、依赖与验收条件的权威记录。Issue 是可变的实施任务；PR/Commit/测试/证据回填到 SR。

## 状态统计

| 状态 | 数量 |
|---|---:|
| DRAFT | 8 |
| READY | 0 |
| IN_PROGRESS | 0 |
| IMPLEMENTED | 0 |
| VERIFIED | 0 |
| BLOCKED | 0 |

## SR 清单

| SR | 标题 | IR | 主要范围 | 状态 | 实施仓 |
|---|---|---|---|---|---|
| [SR-001](SR-001-DSH插件宿主集成.md) | DSH Plugin / Host-Client 集成 | IR-001 | 插件包、生命周期、UI Slot、版本基线 | DRAFT | dsh-skill-studio |
| [SR-002](SR-002-PythonSkill工作区与源码编辑.md) | Python Skill Workspace 与 Source-first 编辑 | IR-002 | Package、Explorer、编辑、保存 | DRAFT | dsh-skill-studio |
| [SR-003](SR-003-Python语言服务与诊断.md) | Python / Skill 语言服务 | IR-002、IR-005 | LSP、补全、跳转、诊断 | DRAFT | dsh-skill-studio |
| [SR-004](SR-004-Procedure执行轨迹可视化.md) | Procedure 执行轨迹可视化 | IR-003 | Trace、节点视图、源码跳转、Run 对比 | DRAFT | dsh-skill-studio |
| [SR-005](SR-005-DSHAgent辅助编写.md) | DSH Agent 辅助编写 | IR-001、IR-004 | Workspace 上下文、DSH 修改、权限与原生反馈 | DRAFT | dsh-skill-studio |
| [SR-006](SR-006-诊断测试与Runtime集成.md) | 诊断、测试与 Runtime 集成 | IR-005 | Python checks、pytest、Runtime handoff | DRAFT | dsh-skill-studio |
| [SR-007](SR-007-在线部署与Workspace持久化.md) | 在线部署与 Workspace 持久化 | IR-006 | Hosted DSH Web、HTTPS、持久化、恢复 | DRAFT | dsh-skill-studio |
| [SR-008](SR-008-Package导入导出与示例.md) | Package 导入导出与示例 | IR-007 | ZIP/目录、模板、样例 | DRAFT | dsh-skill-studio |

## 实施与证据

- 设计基线 Issue：[#1](https://github.com/odango-chan/dsh-skill-studio/issues/1)
- 设计基线 PR：[#2](https://github.com/odango-chan/dsh-skill-studio/pull/2)，OPEN / Draft；最新 Head 以 PR 页面为准。
- 实施 Issue：未创建；SR 均为 DRAFT，不得启动正式实现。
- PR / Commit / Tests / Evidence：尚无产品实现证据，均 NOT_RUN。

## 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 登记 SR-001～SR-008 | 新仓初始化 | Issue #1 |
| 2026-12-02 | 0.1.1 | GPT-6.2（ChatGPT） | 实施与证据 | 回填设计 PR #2 | 追踪基线提交状态 | Issue #1；PR #2 |
| 2026-12-02 | 0.1.2 | GPT-6.2（ChatGPT） | SR-002/SR-008 映射 | 修正 SR 责任范围并取消易过期的 Head 文本 | 保持索引准确 | SR-002、SR-008；PR #2 |
| 2026-12-02 | 0.1.3 | Codex | SR-005 | 更新 Agent 辅助编写的范围与入口 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
