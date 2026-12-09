# SR-003：Python / Skill 语言服务

> 版本：0.2.0 · 状态：DRAFT · 创建日期：2026-12-02 · 修订日期：2026-12-09
> 上游 IR：IR-002、IR-005 · 设计依据：总体架构 §5；F05 Language Services
> 目标仓：odango-chan/dsh-skill-studio

功能设计见 [F05 Language Services](../FD/F05%20Language%20Services.md)、[F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)。A 产品线实现设计见 [skill-python-extension.md](../architecture/skill-python-extension.md)。

## 目标

为 Python-native Skill 作者提供基于标准 Python 语言服务和编辑器语言 API 的语法、类型、补全、跳转与诊断；**不建设自有 Python Parser / Compiler**。本 SR 同时覆盖两条产品线，必须分轨道实施与验收，不得把一条轨道的证据当成另一条轨道的 PASS。

## 产品线与两条轨道

| 轨道 | 产品线 | 形态 | 本轮状态 |
|---|---|---|---|
| A. Skill Python VS Code Extension | A | 独立 VS Code Extension，复用 VS Code 内置 Python 语言支持，不依赖 DSH | 设计，NOT_RUN |
| B. DSH Client | B | Host 进程 + stdio LSP + 浏览器编辑器语言客户端，仅适用于 DSH Client | 设计，NOT_RUN |

共同原则：

- 语言语义以正式 Python 工具链与上游 Skill/Runtime 契约为准，Studio 不另造第二套 Python 语法。
- **LSP 无诊断 ≠ 业务 PASS**，也不等于 Runtime 可执行；类型检查结果不得标成 Skill 业务成功。
- 语言服务不执行 Skill Python、不生成 Procedure，也不改变源码。

## A 轨道：Skill Python VS Code Extension

### 范围

- 复用 VS Code 内置 Python 支持（Python 扩展 / Pylance 或用户已安装的等价语言服务）；Skill Python 不内置第二套 Python parser / grammar / AST frontend。
- 在 VS Code 语言 API 之上提供 Skill DSL 语义高亮、补全、Hover、Definition、References 与诊断。
- 候选语法来自 [ca-runtime-next PR #16](https://github.com/odango-chan/ca-runtime-next/pull/16) 的 **Draft** 候选；PR #16 未冻结，不得写成正式契约，也不得混用 PR #15 原型的 `@node(entry=True)` / `bind=` 语法。
- 对 SKILL.md frontmatter（`name` / `description`）与正式契约认可的入口给出可定位诊断；契约未冻结前不把可选脚本缺失报成错误。
- 语言服务不可用时基础编辑仍可用，并显示明确降级状态。
- 不写第二套 Python 语言服务器，不复制旧 CA-SL YAML LSP。
- 不生成 Procedure、不生成 Python 消费资源、不做 Schema → Python（DEFERRED）。

### 验收条件（A）

- **AC-003-A-01**：Python 文件在 VS Code 原生编辑器内具备真实语言服务能力（语法高亮、补全、诊断），且不依赖 DSH Client。
- **AC-003-A-02**：诊断包含来源、级别、文件与行列位置，点击可定位到源码；问题列表与行内诊断一致。
- **AC-003-A-03**：SKILL.md frontmatter 与候选入口文件的项目级提示可用；可选脚本缺失不产生错误级诊断。
- **AC-003-A-04**：语言服务不可用（未安装、崩溃、禁用）时显示明确降级状态，基础编辑与保存不受影响，且不伪造成功诊断。
- **AC-003-A-05**：未保存修改能触发对应文档版本的诊断；关闭文档或切换 Workspace 后不接收过期或跨 Workspace 诊断。

## B 轨道：DSH Client

### 范围

- 首轮选型以 Pyright language server 为候选。由 Studio Host 按 Workspace 启停独立进程，经 stdio 承载 LSP。
- 受权 Host/Client 通道为浏览器编辑器转发请求、响应与诊断；Host 统一映射文件 URI。
- 编辑器同步缓冲区的打开、修改与关闭事件（`didOpen` / `didChange` / `didClose`），校验文档版本，丢弃旧版本诊断；连接重建后重送打开的缓冲区。
- DSH `dsh-tool-lsp` 是 Agent 代码导航工具（Definition / References / Implementation / Hover），不是 Editor LSP；二者不得混为一谈。
- B 的范围不进入 A；A 也不复用 B 的 Host/stdio 通道。

### 验收条件（B）

- **AC-003-B-01**：DSH Client 编辑器内 Python 文件具备真实语言服务能力（补全、跳转、诊断）。
- **AC-003-B-02**：诊断包含来源、级别、文件与位置，点击可定位源码。
- **AC-003-B-03**：未保存修改触发对应版本的诊断；关闭文档或切换 Workspace 后不接收跨 Workspace 或过期诊断。
- **AC-003-B-04**：语言服务器重启或断开时状态栏标明状态，重连后重送已打开文档；不伪造成功诊断。

## 非目标

- 不开发 Python AST frontend、自有 Compiler 或静态 Graph IR。
- 不把 Skill DSL 的诊断用于推断 Runtime 执行结果或 Owner 授权。
- 不把 LSP 无错误、ruff PASS 或 pytest PASS 混同为同一证据等级。
- 不为 A 引入 DSH 运行时依赖，也不为 B 引入 VS Code Extension 依赖。

## 依赖

- A：VS Code Extension API、VS Code 内置 Python 语言支持、共享 TypeScript Package；不依赖 DSH。
- B：编辑器选型与 DSH Client UI 宿主能力；在线部署时由 Host 环境提供或接入受控语言服务。

## 证据

- 设计 Issue：#1；实施 Issue / PR / Commit 未创建。
- A 轨道 AC-003-A-01..A-05 全部 **NOT_RUN**；B 轨道 AC-003-B-01..B-04 全部 **NOT_RUN**。
- 本轮无 Editor LSP 实测记录；不得以 POC 或 CI 结果替代语义验收。

## 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立初始需求与 AC | 新仓初始化 | IR-002、IR-005；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | 编辑器接入、AC | 补齐 editor LSP 进程、传输、缓冲同步 | 区分 Agent 导航工具 | PR #2；P2-05、P2-07 |
| 2026-12-03 | 0.1.2 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
| 2026-12-09 | 0.2.0 | DeepSeek Harness | 全文 | 拆分 A（Skill Python VS Code Extension）与 B（DSH Client）两条轨道；A 复用 VS Code Python 支持、不写第二 parser、AC-003-A-01..A-05；B 保留原 Host/stdio/浏览器方案、AC-003-B-01..B-04；全部 NOT_RUN | PR #24 第二轮评审 R08 |
