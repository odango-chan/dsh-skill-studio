# SR 总索引

> 版本：0.4.0 · 状态：DRAFT · 更新日期：2026-12-09

SR 是需求范围、责任、依赖与验收条件的权威记录。Issue 是可变的实施任务；PR/Commit/测试/证据回填到 SR。POC 局部证据不自动把整个 SR 升格为 IMPLEMENTED / VERIFIED。

## 产品线 A/B 与 Extension 设计入口

PR #24 第二轮架构整改把产品拆成两条产品线，SR 必须分别归属，不得把一条产品线的证据当成另一条的验收：

| 产品线 | 形态 | 覆盖 SR |
|---|---|---|
| **A. SKILL Studio VS Code Extension Suite（本轮目标）** | Extension Pack + Package Explorer + Skill Python 两个独立 TypeScript Extension | SR-003（A 轨道）、SR-008 |
| **B. SKILL Studio DSH Client（现有已实现产品）** | DSH Cordis Plugin Bundle / CA Mode Preset / 右侧 Studio | SR-001、SR-002、SR-004、SR-005、SR-006、SR-007、SR-009、SR-010；SR-003 B 轨道 |

| SR | 服务产品线 | 说明 |
|---|---|---|
| SR-001 | B | DSH Plugin / Host-Client 集成 |
| SR-002 | B | DSH Client Workspace 与 Source-first 编辑；不定义 Package Explorer |
| SR-003 | **A + B** | A：Skill Python VS Code Extension 语言服务；B：DSH Client Host/stdio LSP |
| SR-004 | B | Procedure 执行轨迹可视化 |
| SR-005 | B | DSH Agent 辅助编写 |
| SR-006 | B | 诊断、测试与 Runtime 集成（A 复用标准工具链，本轮不定义 A 验收） |
| SR-007 | B | 在线部署与 Workspace 持久化 |
| SR-008 | **A** | Skill Python Importer 与 Project 级 Dependency Service；Package Explorer 只读 |
| SR-009 | B | CA 模式 Skill 作者引擎 |
| SR-010 | B | CA 作者知识、提示词与工具体系 |

**A 的 Extension 设计入口：**

- [Package Explorer 只读设计](../architecture/package-explorer-extension.md)
- [Skill Python 设计](../architecture/skill-python-extension.md)
- [公共 Extension API v1](../architecture/extension-api.md)
- [Studio Dependency 契约](../architecture/dependency-contract.md)
- [Extension 打包与 ID](../architecture/extension-packaging.md)
- [Demo Gate 1–4](../architecture/demo-gates.md)
- [PR #24 第二轮评审响应](../architecture/review-response-pr24.md)
- [ADR-0004 两扩展拆分与旧 Studio 依赖契约恢复](../decisions/ADR-0004-%E4%B8%A4%E6%89%A9%E5%B1%95%E6%8B%86%E5%88%86%E4%B8%8E%E6%97%A7Studio%E4%BE%9D%E8%B5%96%E5%A5%91%E7%BA%A6%E6%81%A2%E5%A4%8D.md)

A 的两个 Extension 没有 DSH Client / Core / Session / Workspace Bridge 运行时依赖；Procedure 由用户或 CA 模式维护，不由 Extension 生成；Schema → Python 生成 DEFERRED；A 的 Gate 1–4 当前全部 NOT_RUN。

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
| [SR-002](SR-002-PythonSkill工作区与源码编辑.md) | DSH Client Python Skill Workspace 与 Source-first 编辑 | IR-002 | B：DSH Workspace 绑定、Source 编辑、保存、冲突保护；不定义 Package Explorer | DRAFT | Skill 发现和只读浏览已验证；编辑/保存未实现 |
| [SR-003](SR-003-Python语言服务与诊断.md) | Python / Skill 语言服务 | IR-002、IR-005 | A：Skill Python VS Code Extension 复用 VS Code Python 支持 + Skill DSL 语言服务；B：DSH Client Host/stdio LSP | DRAFT | A/B 两轨道均 NOT_RUN；无 Editor LSP 验收 |
| [SR-004](SR-004-Procedure执行轨迹可视化.md) | Procedure 执行轨迹可视化 | IR-003 | Trace、节点视图、源码跳转、Run 对比 | DRAFT | 无真实 Runtime Trace 接入 |
| [SR-005](SR-005-DSHAgent辅助编写.md) | DSH Agent 辅助编写 | IR-001、IR-004 | Workspace 上下文、DSH 修改、权限与原生反馈 | DRAFT | CA Preset / authoring Skill 已打包；真实模型改写未验收 |
| [SR-006](SR-006-诊断测试与Runtime集成.md) | 诊断、测试与 Runtime 集成 | IR-005 | Python checks、pytest、Runtime handoff | DRAFT | 设计阶段；无 Runtime CLI / 生产 Host 集成 |
| [SR-007](SR-007-在线部署与Workspace持久化.md) | 在线部署与 Workspace 持久化 | IR-006 | Hosted DSH Web、HTTPS、持久化、恢复 | DRAFT | Pages 静态 Worker 预览已部署；Hosted DSH Web 未部署 |
| [SR-008](SR-008-Package导入导出与示例.md) | Skill Package 导入与 Project Dependency Service | IR-007 | A：Skill Python Importer + Dependency Service；Package Explorer 只读；Schema 原始内容导入；ZIP/模板/示例 DEFERRED | DRAFT | 设计阶段；未实施、未实测 |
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
- PR #24 第二轮为设计整改（docs-only）：A 产品线 Gate 1–4 全部 NOT_RUN，无扩展实现或 Windows VS Code Desktop 实测。
- CA 模式功能级详细设计见 [F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)，IR-008 为其上游需求意图。

## 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-03 | 0.2.0 | GPT-6.2 | 状态统计、SR 清单、实施证据 | 回填 PR #4/#5 和静态 Pages 部署，并区分局部 POC 与正式 SR 验收 | 修正初始化时“无产品实现证据”的过期说明 | PR #4、#5；Run #47064108788 |
| 2026-12-03 | 0.3.0 | GPT-6.2 | SR-009、SR-010 | 新增 CA 作者引擎及公共知识/提示词/工具需求 | 将 CA 模式从 Preset 注册拆成可设计、可验收的产品能力 | IR-008；FD-001～FD-009 |
| 2026-12-03 | 0.3.1 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
| 2026-12-09 | 0.4.0 | DeepSeek Harness | 产品线说明、SR 清单、实施证据 | 增加 A/B 产品线与 Extension 设计入口；明确 SR-003 同时服务 A/B、SR-008 归 A；更新 SR-002/003/008 范围与 POC 描述，删除旧的生成/缓存类错误承诺；标注 Gate 全部 NOT_RUN | PR #24 第二轮架构整改 R08 |
