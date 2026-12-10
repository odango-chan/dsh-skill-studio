# F05 Language Services

> 版本：0.2.0 · 状态：DRAFT · 日期：2026-12-09

关联需求见 [SR-003-Python语言服务与诊断](../SR/SR-003-Python%E8%AF%AD%E8%A8%80%E6%9C%8D%E5%8A%A1%E4%B8%8E%E8%AF%8A%E6%96%AD.md)。A 产品线的实现设计见 [skill-python-extension.md](../architecture/skill-python-extension.md)。本功能横跨两条产品线，必须分轨道描述，不得互相冒充。

当前证据：两条轨道的编辑器语言服务均 **NOT_RUN**；没有任何 Editor LSP 实测通过记录。LSP 无诊断 ≠ 业务 PASS，也不等于 Runtime 可执行。

## 0. 两条轨道

| 轨道 | 产品线 | 范围 | 当前状态 |
|---|---|---|---|
| A. Skill Python VS Code Extension | A（本轮设计） | 在 VS Code 原生编辑器内为 Python DSL 提供语义高亮、补全、Hover、Definition、References 与诊断；复用 VS Code 内置 Python 支持 | 设计阶段，NOT_RUN |
| B. DSH Client | B（现有产品线） | 保留原 Host 进程 + stdio + 浏览器编辑器 LSP 设计，仅适用于 DSH Client | 设计阶段，NOT_RUN |

两条轨道不共享运行时：A 不依赖 DSH Client / Core / Session / Workspace Bridge；B 不依赖 VS Code Extension Suite。语言语义都以正式 Python 工具链和上游 Skill 契约为准，Studio 不定义第二套 Python 语义。

## A. Skill Python VS Code Extension（本轮设计）

### F05-A.01 复用 VS Code 内置 Python 语言支持

- Python 语法高亮、缩进、括号匹配和格式化入口由 VS Code 内置 Python 支持（Python 扩展 / Pylance 或用户已安装的等价语言服务）提供。
- Skill Python **不实现第二套 Python parser / grammar / AST frontend**，也不内置第二套 Python 语言服务器。
- 语言服务不可用（未安装 Python 扩展、服务崩溃、工作区被禁用）时，基础文本编辑仍可继续；状态栏或通知说明降级原因，不伪造诊断，也不显示“已验证”。

### F05-A.02 Skill DSL 语义增强

- 在 VS Code 语言 API 之上提供 Skill DSL 语义能力：语义高亮、补全、Hover、Definition、References、诊断。
- 候选语法来自 [ca-runtime-next PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16) 的 **Draft** 候选：顶层 `@node`、入口推断、`ctx.use()` 赋值捕获、Predicate 引用、普通 Python 分支、立即 `ctx.next()`、终止 outcome、跨 Node 引用。
- PR #16 尚未冻结：不得把 Draft 语法写成正式契约，也不得混用 PR #15 原型的 `@node(entry=True)` / `bind=` 语法。
- 语言服务只做编辑期辅助：**LSP 无诊断 ≠ 业务 PASS**，也不证明 Runtime 可执行、Owner 授权或 Skill 语义正确。

### F05-A.03 Skill metadata / entry-point awareness

- 对 SKILL.md frontmatter（`name` / `description`）与当前正式 Skill/Runtime 契约认可的入口给出可定位诊断。
- 上游契约未冻结前，不把可选脚本（`when.py`、`contract.py` 等）缺失报成错误；`scripts/procedure.py` 只作为候选路径提示。
- 诊断只提示可核验的事实，不推测 Capability / Owner / Runtime 授权状态。

### F05-A.04 编辑器内反馈

- 补全在光标处展开；Hover 显示实际符号说明；跳转后可返回原位置。
- 诊断同时显示在行内与 Problems 面板，带来源、级别、文件与行列位置；点击定位到对应文件版本。
- 语言服务重启或断开时撤销旧版本结果并在状态栏标明状态；未保存缓冲区触发的结果必须与编辑器文档版本一致，不显示已过期诊断。
- 文档关闭、切换 Workspace 或 Project 后，不接收跨 Workspace 或过期诊断。

### F05-A.05 边界与验收

- 不生成 Procedure、不生成 Python 消费资源、不做 Schema → Python；这些属于 DEFERRED 能力（见 [F07](F07%20Package%20%26%20Dependency%20Lifecycle.md)）。
- 不执行 Skill Python，不接 Runtime；执行结果与语言诊断分层展示。
- 验收条件见 SR-003 的 **AC-003-A-01..A-05**；本轮全部 NOT_RUN，需在 Windows VS Code Desktop 实测后回填。

## B. DSH Client（现有产品线）

以下保留原 DSH Client 语言服务设计，**仅适用于 B 产品线**，不得作为 A 产品线两个 Extension 的运行时依赖。

### F05-B.01 DSH Client 编辑器接入

Host 按 Workspace 管理 Python 语言服务器；Editor 同步文档及版本。按位置请求补全、Hover、定义和引用，丢弃过期响应，断线后重送已打开文档。

### F05-B.02 进程、传输与缓冲同步

沿用 SR-003 的 Pyright 候选方案。Host 按 Workspace 启停语言服务器，以 stdio 承载 LSP，将受权 Client 的文档 URI 映射到同一根。打开、编辑、关闭分别同步 `didOpen`、`didChange`、`didClose`。Client 记录文档版本和请求身份；丢弃其他 Workspace、旧文档版本和已关闭标签的诊断与位置。服务重启时按当前缓冲重发已打开文档。验证补全和跳转应包含未保存的符号修改。

### F05-B.03 B 的边界

- DSH `dsh-tool-lsp` 是 Agent 代码导航工具（Definition / References / Implementation / Hover），**不是** Editor LSP；两者不得混为一谈。
- 验收条件见 SR-003 的 **AC-003-B-01..B-04**；本轮全部 NOT_RUN。
- B 的语言服务实现不进入 A 的 Scope，A 也不复用 B 的 Host/stdio 通道。

## 修订记录

| 日期 | 版本 | 修订者/模型 | 修改 | 原因 |
|---|---|---|---|---|
| 2026-12-04 | 0.1.2 | Codex | 补充实现边界、数据流与验证路径 | 首轮设计整理 |
| 2026-12-09 | 0.2.0 | DeepSeek Harness | 拆分为 A（Skill Python VS Code Extension）与 B（DSH Client）两条语言服务轨道；A 复用 VS Code Python 支持、不写第二 parser；B 保留原 Host/stdio 设计；全部标 NOT_RUN | PR #24 第二轮评审 R08 |
