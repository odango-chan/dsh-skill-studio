# 旧 Studio 功能迁移盘点（摘要入口）

> 版本：0.3.0 · 状态：DRAFT · 日期：2026-12-09  
> 旧仓固定来源：[ca-skill-studio-demo main](https://github.com/odango-chan/ca-skill-studio-demo/tree/9505e9f9bc4359be4438f2c5c39c49f93f9f785a)

本文件保留为旧路径的摘要入口。完整逐项证据、当前 DSH POC 状态和每项功能的继承决定，统一维护在：

- [00-existing-capability-inventory.md](../design/00-existing-capability-inventory.md)
- [01-product-functional-reorganization.md](../design/01-product-functional-reorganization.md)

## 迁移结论

| 旧 Studio 能力 | 新产品处理 |
|---|---|
| 旧 Package Explorer 语义项目视图 | 作为独立 TypeScript VS Code Extension 重建；与 DSH Workspace 文件树分离。DSH 自身的 Workspace / Skill 浏览仍由 DSH Client 负责 |
| Source 编辑、文件保存、Undo/Redo、冲突保护 | 保留；接入 DSH 原生 Workspace 和编辑器能力 |
| Source / Preview 双栏、Markdown Preview | 保留；Source 为唯一真源，Preview 为只读派生视图 |
| Python / Markdown 语法高亮 | 复用 VS Code 原生 Python / Markdown 支持；Skill Python 扩展增加 Python DSL 语义高亮 |
| 旧 CA-SL YAML LSP / semantic tokens | 不直接迁移；新目标是 Python / Skill 语言服务 |
| 旧 D1–D4 Procedure / Node 图形编辑 | 不继承；以后只读消费真实 Runtime Trace |
| CA-SL Compiler Check / Build / Inspect | 不继承；使用 Python 标准工具链和真实 Runtime 结果 |
| 独立 AI Authoring Tab / Change Set / Diff Patch | 不继承旧实现；改为 DSH 原生 CA Agent Preset 和工具 |
| 原生 Chat、无模式切换、无重复 Chat 入口 | 复用 DSH 原生 Chat / Session |
| ZIP / 目录导入导出、模板和 Examples | **DEFERRED / 后续**：不在 Gate 1–4，由后续 SR 设计；Package Explorer 只读，Skill Python 本轮不承载该能力 |
| Package Dependencies / Lock / Schema IntelliSense | 按 [dependency-contract.md](dependency-contract.md) 恢复真实契约：声明 + Lock + 不可变 Snapshot + Digest + 显式 Add / Refresh / Update Lock / Remove（含 UNCERTAIN、Remove 不 GC、Refresh 只观察）。Package Explorer 只读展示，Skill Python 首期 Importer / Dependency Service；不复制退役 Compiler lock；**无独立 cache、无自动 GC、无原子 Lock、无生成 Python** |
| 浏览器 OPFS / IndexedDB 持久化 | 不作为新产品服务端持久化方案；完整在线版采用 Hosted DSH Web |

## 当前新仓边界

**术语澄清：** 本文所说的 DSH Workspace / Skill 浏览是 DSH Client 自己的 Session 文件导航。Package Explorer 是独立只读基础 VS Code Extension，拥有自己的 Activity Bar 入口和公开 API；Skill Python 是另一个独立功能 Extension。二者均与 DSH Client / Core 无运行时依赖，Package Explorer 不承载 Importer、Dependency 写操作或 Python 作者功能。Procedure 由用户直接编辑工作区，或未来由 B 产品线的 DSH Chat（DSH Web 右侧 Studio/Chat 或 SKILL Studio VS Code 扩展 0.4.0 的 Secondary Side Bar DSH Chat）的 CA 模式生成/修改，**不由这两个 Extension 生成**；Schema → Python 生成（含 `generated/python/`）DEFERRED。

- DSH Host / Client / Bundle、CA 模式 Agent Preset 已进入 main。
- Workspace Skill 发现与只读浏览已进入 main。
- Pages 静态 DSH Web Worker 预览已部署。
- 完整 Source Editor、写入保存、Agent 修改同步、Python LSP、Runtime、导入导出和 Hosted DSH Web 尚未完成。

## 不可混淆的历史状态

旧 Demo 的 Procedure Designer 曾经真实实现，但当前旧仓产品已退役 D1–D4 图形修改 UI；当前只保留只读 Source 投影。旧 Demo 的 AI Authoring F1–F4 曾经合入并部署，但新产品不应复制它的自有 Agent Loop、Change Set 和 Patch Engine。旧 Demo 的 CA-SL YAML / Compiler 能力不等于新 Python-native Skill 的实现。

本轮只做新仓设计与文档重组，不修改旧仓，也不把旧仓已实现功能写成新仓已实现。

## 修订记录

| 日期 | 版本 | 修改 | 原因 |
|---|---|---|---|
| 2026-12-03 | 0.2.0 | 建立旧功能迁移结论摘要与当前新仓边界 | 文档重组 |
| 2026-12-09 | 0.3.0 | Package Dependencies 行改为引用 dependency-contract.md 恢复的真实能力并删除旧实现并不存在的后续增强能力；ZIP/模板/示例标 DEFERRED；补充 Procedure 与 Schema→Python 边界、两 Extension 无 DSH 运行时依赖 | PR #24 第二轮架构整改 R01/R07/R08 |
