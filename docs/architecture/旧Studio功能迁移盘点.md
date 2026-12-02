# 旧 Skill Studio 功能迁移盘点

> 版本：0.1.1 · 状态：DRAFT · 日期：2026-12-02  
> 来源仓固定快照：[ca-skill-studio-demo main](https://github.com/odango-chan/ca-skill-studio-demo/tree/9505e9f9bc4359be4438f2c5c39c49f93f9f785a)

## 1. 迁移原则

不是把旧仓代码整体复制到新仓。先保留仍适用于 Python-native Skill 的作者体验，再按新语言模型重做语义和运行视图。旧仓继续作为历史实现和测试证据来源，不直接修改上游或假设可原样复用。

## 2. 保留并重新实现

| 旧能力 | 新仓处理 | 说明 |
|---|---|---|
| Theia Browser 在线工作台 | 保留在线目标，改为 Hosted DSH Web | 旧 Theia 不作为新宿主前提 |
| Source / Preview 双栏 | 保留 | Source 是真源，Preview 派生 |
| Package Explorer | 保留 | 面向 Python Skill Package |
| Monaco/Python/YAML 语法服务 | 选择性复用/重做 | 以 DSH Client 兼容性和 LSP 为准 |
| 多文件编辑、保存、冲突检测 | 保留 | 需与 DSH Workspace 对接 |
| Agent 文件改动反馈 | 复用 DSH | 在原生会话查看工具结果、改动与历史 |
| AI Chat 侧边栏 | 改为 DSH Agent 原生能力 | 不在 Studio 重做 Agent Loop |
| ZIP/目录导入导出 | 保留 | 适配 Python-native Package |
| Examples / 模板 | 重做 | 以 SKILL.md + scripts 为模板 |

## 3. 必须重做

| 旧能力 | 原因 | 新方向 |
|---|---|---|
| YAML Procedure 静态 DAG 画布 | 新作者模型用普通 Python 控制流 | Trace-based Procedure View |
| YAML Contract / Predicate Designer | 新作者模型的 Contract/Check API 不同 | Source-first Python + 标准 LSP |
| Compiler Check / Build / Verify 面板 | 新模型明确不自建 Compiler | LSP / pytest / Runtime 结果分层 |
| YAML 语义跳转/补全 | 语义来源改变 | Python LSP + Skill-aware hints |
| AI Procedure Patch Engine | 由 DSH 原生 Agent 修改源码 | Studio 编辑器观察 Workspace 文件变化 |
| Compiler/WASM Worker | 新模型不需要 Compiler | 移除；不要在新仓复制 |

## 4. 暂缓或不迁移

- CA-SL 1.6.0 Interface Package Publisher、Compiler API/Artifact 相关编辑 UI。
- 旧 v1alpha5 语法兼容与迁移器。
- 旧 D1/D2/D3/D4 Visual Designer mutation controls。
- Classic Preview 与旧 Workbench/Console 切换。
- 未被新 Python 作者模型消费的 YAML 专属表单。
- 旧版真实 Runtime/5GC 功能验证面板；这些归 Runtime/业务宿主，不属于 Studio 作者工作台。

## 5. 旧仓与新仓边界

- 旧仓保留旧实现、测试、Pages 历史和迁移证据。
- 新仓拥有 Python-native DSH 插件实现。
- 只有明确选定的无语义依赖（例如通用编辑器组件、ZIP 安全处理测试）才可复用；每次复用需记录来源路径、固定 SHA、许可证和测试。
- 不在本轮修改旧仓，不将旧仓状态同步写成新仓已实现。

## 6. 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 盘点旧 Studio 能力并划分保留/重做/暂缓 | 新仓按 Python-native 目标重建 | IR-002、IR-003、IR-005；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | §2–§3 | 将旧 Agent 修改与审阅功能归到 DSH | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
