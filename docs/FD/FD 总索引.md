# 功能详细设计目录

每个一级功能对应一篇同编号、同名文档；子功能按功能树编号写在该篇中。

| 功能设计 | 关联需求 |
|---|---|
| [F00 DSH Platform Integration](F00%20DSH%20Platform%20Integration.md) | SR-001 |
| [F01 DSH Workspace & Skill Navigator](F01%20DSH%20Workspace%20%26%20Skill%20Navigator.md) | SR-002 |
| [F02 Source Workbench](F02%20Source%20Workbench.md) | SR-002 |
| [F03 Preview & Inspector](F03%20Preview%20%26%20Inspector.md) | SR-002 |
| [F04 CA Mode Authoring System](F04%20CA%20Mode%20Authoring%20System.md) | SR-009、SR-010、SR-005、SR-006、SR-008、SR-002、SR-003 |
| [F05 Language Services](F05%20Language%20Services.md) | SR-003 |
| [F06 Diagnostics & Testing](F06%20Diagnostics%20%26%20Testing.md) | SR-006 |
| [F07 Package & Dependency Lifecycle](F07%20Package%20%26%20Dependency%20Lifecycle.md) | SR-008 |
| [F08 Execution Explorer](F08%20Execution%20Explorer.md) | SR-004 |
| [F09 Hosted Deployment & Persistence](F09%20Hosted%20Deployment%20%26%20Persistence.md) | SR-007 |

旧版 CA 专题及当时的修订记录见[重排前的设计快照](https://github.com/odango-chan/dsh-skill-studio/tree/c6470171c4e3e2f61072859bf2f35d953408cfb4/docs/FD)。

## Extension Suite 设计入口（A 产品线）

PR #24 第二轮架构整改把产品拆成 A（SKILL Studio VS Code Extension Suite）与 B（SKILL Studio DSH Client）两条产品线。A 的详细设计入口如下：

| 文档 | 内容 |
|---|---|
| [Package Explorer 只读设计](../architecture/package-explorer-extension.md) | 独立只读基础 Extension、Activity Bar、只读语义、Import 入口归属 |
| [Skill Python 设计](../architecture/skill-python-extension.md) | 独立功能 Extension、Python DSL 语言服务、Schema 原始内容导入、首期 Dependency Service |
| [公共 Extension API v1](../architecture/extension-api.md) | Project 级只读 API、ResourceProvider、生命周期与错误隔离 |
| [Studio Dependency 契约](../architecture/dependency-contract.md) | 旧 Studio Dependency 契约的真实恢复：声明、Lock、Snapshot、Digest、生命周期语义 |
| [Extension 打包与 ID](../architecture/extension-packaging.md) | 三个 Extension ID、manifest、VSIX 离线安装顺序 |
| [Demo Gate 1–4](../architecture/demo-gates.md) | 本轮有限 Demo 的验收边界与状态 |
| [PR #24 第二轮评审响应](../architecture/review-response-pr24.md) | R01–R08 问题响应矩阵与交付清单 |
| [ADR-0004 两扩展拆分与旧 Studio 依赖契约恢复](../decisions/ADR-0004-%E4%B8%A4%E6%89%A9%E5%B1%95%E6%8B%86%E5%88%86%E4%B8%8E%E6%97%A7Studio%E4%BE%9D%E8%B5%96%E5%A5%91%E7%BA%A6%E6%81%A2%E5%A4%8D.md) | 产品架构决策记录 |

> 三个交付单元为 Package Explorer（`odango-chan.skill-package-explorer`）、Skill Python（`odango-chan.skill-python`）、SKILL Studio Pack（`odango-chan.skill-studio-pack`）。两个 Extension 没有 DSH 运行时依赖；Procedure 由用户或 CA 模式维护；Schema → Python 生成 DEFERRED；本轮 docs-only，Gate 1–4 全部 NOT_RUN。

## UI 设计稿

[工作区双栏与导航](assets/workbench.png) · [Schema 导入与缺失依赖](assets/schema-import.png) · [交付检查与晋级条件](assets/delivery.png)。布局与键盘操作见 F03，MAS 作者流程见 F04。
