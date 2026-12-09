# SKILL Studio 文档地图

**当前基线：** 2026-12-09（PR #24 第二轮设计整改）。main SHA 本轮未重新固定，不编造新的提交号；以下历史 POC 证据仍指向此前记录。

## 当前产品与实现

1. [根 README](../README.md) — 产品定位、当前 POC、固定版本和部署边界。
2. [既有能力盘点](design/00-existing-capability-inventory.md) — 对 ca-skill-studio-demo 历史实现和 DSH Next 当前 POC 的逐项审计。
3. [产品与功能重组方案](design/01-product-functional-reorganization.md) — 功能域、职责边界、双栏布局、CA Mode 工作流和路线图。
4. [总体架构](architecture/总体架构.md) — 两条产品线 A（VS Code Extension Suite）/ B（DSH Client）的技术边界。
5. [DSH Web POC](architecture/DSH-Web-POC.md) — PR #4 / #5 的实现、测试和未完成验收。
6. [在线部署与持久化](architecture/在线部署与持久化.md) 与 [部署蓝图](../deploy/README.md) — Pages 静态预览和 Hosted DSH Web 的边界。
7. [A 产品线：SKILL Studio VS Code Extension Suite](#a-产品线skill-studio-vs-code-extension-suitepr-24-第二轮设计) — Package Explorer / Skill Python / 公共 API / Dependency 契约 / 打包 / Demo Gate / 评审响应 / [ADR-0004](decisions/ADR-0004-%E4%B8%A4%E6%89%A9%E5%B1%95%E6%8B%86%E5%88%86%E4%B8%8E%E6%97%A7Studio%E4%BE%9D%E8%B5%96%E5%A5%91%E7%BA%A6%E6%81%A2%E5%A4%8D.md) 入口。

## A 产品线：SKILL Studio VS Code Extension Suite（PR #24 第二轮设计）

1. [Package Explorer 只读设计](architecture/package-explorer-extension.md) — 独立只读基础 Extension、Activity Bar、只读语义、Import 入口归属。
2. [Skill Python 设计](architecture/skill-python-extension.md) — 独立功能 Extension、Python DSL 语言服务、Schema 原始内容导入、首期 Dependency Service。
3. [公共 Extension API v1](architecture/extension-api.md) — Project 级只读 API、ResourceProvider 生命周期与错误隔离。
4. [Studio Dependency 契约](architecture/dependency-contract.md) — 旧 Studio Dependency 契约的真实恢复（声明 / Lock / Snapshot / Digest / 生命周期）。
5. [Extension 打包与 ID](architecture/extension-packaging.md) — 三个 Extension ID、manifest、VSIX 离线安装顺序。
6. [Demo Gate 1–4](architecture/demo-gates.md) — 本轮有限 Demo 的验收边界。
7. [PR #24 第二轮评审响应](architecture/review-response-pr24.md) — R01–R08 逐项响应矩阵与交付文件清单。
8. [ADR-0004 两扩展拆分与旧 Studio 依赖契约恢复](decisions/ADR-0004-%E4%B8%A4%E6%89%A9%E5%B1%95%E6%8B%86%E5%88%86%E4%B8%8E%E6%97%A7Studio%E4%BE%9D%E8%B5%96%E5%A5%91%E7%BA%A6%E6%81%A2%E5%A4%8D.md) — 产品架构决策。

> 三个交付单元：Package Explorer（`odango-chan.skill-package-explorer`）、Skill Python（`odango-chan.skill-python`）、SKILL Studio Pack（`odango-chan.skill-studio-pack`）。两个 Extension 没有 DSH 运行时依赖；Procedure 由用户或 CA 模式维护；Schema → Python 生成 DEFERRED；本轮 docs-only，Gate 1–4 全部 **NOT_RUN**。

## 功能级详细设计（FD）

CA 模式的功能详细设计见 [F04 CA Mode Authoring System](FD/F04%20CA%20Mode%20Authoring%20System.md)。[FD 总索引](FD/FD%20总索引.md) 另列 A 产品线的 Extension Suite 设计入口。FD 位于 IR 与 SR 之间；F05 Language Services 与 F07 Package & Dependency Lifecycle 已按 A/B 两条产品线拆分。

## 需求与治理

- [功能树与需求追踪基线](治理/功能树与需求追踪基线.md)
- [IR 总登记册](IR/IR%20总登记册.md)
- [FD 总索引](FD/FD%20总索引.md)
- [SR 总索引](SR/SR%20总索引.md)
- [SR 管理规范](治理/SR管理规范.md)
- [修订记录](治理/修订记录.md)

## SR 设计

| SR | 主题 | 当前实现边界 |
|---|---|---|
| SR-001 | DSH 插件宿主集成 | Host / Client / Bundle 与原生安装卸载 POC 已验证；完整 SR 验收仍待完成 |
| SR-002 | DSH Client Python Skill Workspace 与源码编辑 | Workspace Skill 发现/只读浏览已验证；编辑、保存、冲突保护未完成；不定义 Package Explorer |
| SR-003 | Python / Skill 语言服务 | A（Skill Python VS Code Extension）与 B（DSH Client LSP）两轨道均 NOT_RUN |
| SR-004 | Procedure 执行轨迹可视化 | 设计阶段；依赖真实 Runtime Trace |
| SR-005 | DSH Agent 辅助编写 | CA Preset 已注册；真实模型驱动的多文件修改闭环未验收 |
| SR-006 | 诊断、测试与 Runtime 集成 | 设计阶段；Runtime CLI / 生产 Host 集成未就绪 |
| SR-007 | 在线部署与 Workspace 持久化 | Pages 静态 Worker 预览已部署；Hosted DSH Web 未部署 |
| SR-008 | Skill Package 导入与 Project Dependency Service | A 产品线设计阶段；Package Explorer 只读，Skill Python 承载 Importer/Dependency Service；ZIP/模板/示例 DEFERRED |
| SR-009 | CA 模式 Skill 作者引擎 | 设计阶段；少量提示词生成 SKILL.md / Python 尚未验收 |
| SR-010 | CA 作者知识、提示词与工具体系 | 设计阶段；知识检索、Prompt Library 和语义工具尚未验收 |

## 当前证据口径

- 本轮文档基线日期：2026-12-09（PR #24 第二轮设计整改）。main SHA 未在本轮重新核验，故不在此固定新提交号。
- 历史 POC 证据（仍指向其原始记录）：PR #5 exact PR Head workflow [#47063200785](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47063200785)；main Pages deployment workflow [#47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788)。
- DSH POC：0.2.2-rc.5 / 9c2670d3bce5275e0d1610272958121af87787bb。
- Issue [#3](https://github.com/odango-chan/dsh-skill-studio/issues/3) 仍 OPEN。POC PASS 只证明对应测试范围，不自动关闭 SR 的全部 AC。
- PR #24 第二轮为 docs-only 设计整改；A 产品线 Gate 1–4 全部 NOT_RUN，未实现、未在 Windows VS Code Desktop 实测、未合并、未发布。

## 历史材料

旧仓 ca-skill-studio-demo 的 Theia、CA-SL YAML、Compiler、D1–D4 Designer 和 AI Authoring 文档保留为历史实现证据。它们不自动成为新产品的实现契约。重组结论以 [既有能力盘点](design/00-existing-capability-inventory.md) 和 [产品与功能重组方案](design/01-product-functional-reorganization.md) 为准。

## 修订记录

| 日期 | 版本 | 修改 | 原因 |
|---|---|---|---|
| 2026-12-03 | 0.1.0 | 建立文档地图、产品实现清单、FD/治理入口与 SR 边界表 | 新仓文档整理 |
| 2026-12-09 | 0.2.0 | 基线日期改为 2026-12-09；新增 A 产品线 Extension Suite 设计入口（Package Explorer / Skill Python / API / Dependency 契约 / 打包 / Gate / 评审响应 / ADR-0004）；更新 SR-002/003/008 范围；标注 PR #24 第二轮整改与 Gate 全部 NOT_RUN | PR #24 第二轮架构整改 R08 |
