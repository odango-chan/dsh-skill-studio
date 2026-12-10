# SKILL Studio — 旧仓库归档交接入口

> **状态：准备归档（Archive-ready）。** 已无开放 PR，所有远端分支均与 main 指向同一提交；GitHub Archive 开关尚未启用。本仓库保留旧版实现、设计讨论、PR、Issue 与验证证据，不再作为开发基线。

**后续唯一开发仓库：** [odango-chan/skill-studio-next](https://github.com/odango-chan/skill-studio-next)

## 为什么迁移

旧仓库在演进过程中同时承载 DSH Cordis Client、VS Code DSH Chat 集成，以及后来设计的独立 VS Code Extension Suite。现在将其收敛为两条明确产品线，并在 skill-studio-next 重新建立 TypeScript 架构与实施基线。旧 JavaScript / TypeScript 代码只作行为和证据参考，不作为直接迁移或兼容基线。

## 最终架构基线

- **A：SKILL Studio VS Code Extension Suite**：Package Explorer（独立只读基础 Extension）+ Skill Python（独立功能 Extension）+ 仅组合安装的 Pack。A 不依赖 DSH 运行时。
- **B：SKILL Studio DSH 产品线**：DSH Cordis Plugin Bundle、CA Mode Agent Preset，以及 VS Code Secondary Side Bar 中的真实 DSH Chat 集成。B 复用 DSH 的 Agent / Session / Tool / Permission 能力。
- **第一条重构垂直切片：** 最小 TypeScript Foundation → Package Explorer Demo → Skill Python 集成 → 更广泛的 TypeScript 重构。
- Schema 导入首期只保留原始内容；Schema → Python 生成 DEFERRED。Procedure 由用户或 CA 模式维护，不由 Package Explorer / Skill Python 生成。
- DSH Web / Cordis Client 的官方 Document Preview 与 VS Code Desktop 的原生 Markdown Preview 是不同宿主能力，不得混用。

## 重要设计入口

- [总体架构](docs/architecture/总体架构.md)
- [Package Explorer 设计](docs/architecture/package-explorer-extension.md)
- [Skill Python 设计](docs/architecture/skill-python-extension.md)
- [公共 Extension API](docs/architecture/extension-api.md)
- [Dependency 契约](docs/architecture/dependency-contract.md)
- [Extension 打包与 ID](docs/architecture/extension-packaging.md)
- [Demo Gate 1–4](docs/architecture/demo-gates.md)
- [ADR-0004：两扩展拆分与旧 Studio 依赖契约恢复](docs/decisions/ADR-0004-两扩展拆分与旧Studio依赖契约恢复.md)
- [最终交接记录](docs/archive/FINAL-HANDOFF.md)

## 状态口径

- PR #24 已将 A 产品线设计合入 main；Gate 1–4 仍为 **NOT_RUN**，没有把设计合并等同于 Extension 已实现。
- B 产品线 0.4.0 的 DSH Chat / Preview / 生命周期实现已合入 main；它不是正式发布版本。Issue #16、#29、#30、#31 的后续事项需在新仓库重新登记或关联。
- 旧仓库中的 Issue / PR / commit / evidence 保留为审计历史。不要在本仓库继续开展新功能或 TypeScript 重构。
