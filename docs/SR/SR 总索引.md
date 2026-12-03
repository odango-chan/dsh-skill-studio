# SR 总索引

> 版本：0.3.1 · 状态：DRAFT · 更新日期：2026-12-03

SR 是需求范围、责任、依赖与验收条件的权威记录。Issue 是可变的实施任务；PR/Commit/测试/证据回填到 SR。POC 局部证据不自动把整个 SR 升格为 IMPLEMENTED / VERIFIED。

## 状态统计

| 状态 | 数量 |
|---|---:|
| DRAFT | 10 |
| READY | 0 |
| IN_PROGRESS | 0 |
| IMPLEMENTED | 0 |
| VERIFIED | 0 |
| BLOCKED | 0 |

## SR 清单

| SR | 标题 | IR | 主要范围 | 状态 | 当前 POC |
|---|---|---|---|---|---|
| [SR-001](SR-001-DSH插件宿主集成.md) | DSH Plugin / Host-Client 集成 | IR-001 | 插件包、生命周期、UI Slot、版本基线 | DRAFT | Host / Client / Bundle 与 native Profile smoke 已验证 |
| [SR-002](SR-002-PythonSkill工作区与源码编辑.md) | Python Skill Workspace 与 Source-first 编辑 | IR-002 | Workspace、Explorer、编辑、保存 | DRAFT | Skill 发现和只读浏览已验证；编辑/保存未实现 |
| [SR-003](SR-003-Python语言服务与诊断.md) | Python / Skill 语言服务 | IR-002、IR-005 | LSP、补全、跳转、诊断 | DRAFT | 无 Editor Python LSP 验收 |
| [SR-004](SR-004-Procedure执行轨迹可视化.md) | Procedure 执行轨迹可视化 | IR-003 | Trace、节点视图、源码跳转、Run 对比 | DRAFT | 无真实 Runtime Trace 接入 |
| [SR-005](SR-005-DSHAgent辅助编写.md) | DSH Agent 辅助编写 | IR-001、IR-004 | Workspace 上下文、DSH 修改、权限与原生反馈 | DRAFT | CA Preset / authoring Skill 已打包；真实模型改写未验收 |
| [SR-006](SR-006-诊断测试与Runtime集成.md) | 诊断、测试与 Runtime 集成 | IR-005 | Python checks、pytest、Runtime handoff | DRAFT | 设计阶段；无 Runtime CLI / 生产 Host 集成 |
| [SR-007](SR-007-在线部署与Workspace持久化.md) | 在线部署与 Workspace 持久化 | IR-006 | Hosted DSH Web、HTTPS、持久化、恢复 | DRAFT | Pages 静态 Worker 预览已部署；Hosted DSH Web 未部署 |
| [SR-008](SR-008-Package导入导出与示例.md) | Package 导入导出与示例 | IR-007 | ZIP/目录、模板、样例 | DRAFT | 新仓尚未实现导入导出 |
| [SR-009](SR-009-CA模式Skill作者引擎.md) | CA 模式 Skill 作者引擎 | IR-008 | 少量提示词、SKILL.md 生成、动态/确定性 Python、Procedure 晋级 | DRAFT | 设计阶段；当前仅有 CA Preset / 作者 Skill 打包证据 |
| [SR-010](SR-010-CA作者知识提示词与工具体系.md) | CA 作者知识、提示词与工具体系 | IR-008 | 公共知识、Prompt Library、Schema / Capability 检索和 CA 语义工具 | DRAFT | 设计阶段；无完整知识检索和专用工具验收 |

## 实施与证据

- 设计基线 Issue：[ #1](https://github.com/odango-chan/dsh-skill-studio/issues/1)
- 设计基线 PR：[ #2 已合入](https://github.com/odango-chan/dsh-skill-studio/pull/2)
- 插件与 CA Preset POC：[PR #4](https://github.com/odango-chan/dsh-skill-studio/pull/4)
- Workspace Skill 浏览 POC：[PR #5](https://github.com/odango-chan/dsh-skill-studio/pull/5)
- PR #5 最终 Head 工作流：[Run #47063200785](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47063200785)
- main Pages 静态预览部署：[Run #47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788)
- 完整 POC Issue：[ #3](https://github.com/odango-chan/dsh-skill-studio/issues/3)，仍 OPEN
- SR-001～SR-010 均保持 DRAFT；AC 不因 POC 局部 PASS 自动完成。
- CA 模式功能级详细设计见 [F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)，IR-008 为其上游需求意图。

## 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-03 | 0.2.0 | GPT-6.2 | 状态统计、SR 清单、实施证据 | 回填 PR #4/#5 和静态 Pages 部署，并区分局部 POC 与正式 SR 验收 | 修正初始化时“无产品实现证据”的过期说明 | PR #4、#5；Run #47064108788 |
| 2026-12-03 | 0.3.0 | GPT-6.2 | SR-009、SR-010 | 新增 CA 作者引擎及公共知识/提示词/工具需求 | 将 CA 模式从 Preset 注册拆成可设计、可验收的产品能力 | IR-008；FD-001～FD-009 |
| 2026-12-03 | 0.3.1 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
