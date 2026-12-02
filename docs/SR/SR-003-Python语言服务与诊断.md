# SR-003：Python / Skill 语言服务

> 版本：0.1.0 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-002、IR-005 · 设计依据：总体架构 §4  
> 目标仓：odango-chan/dsh-skill-studio

## 目标
提供基于标准 Python Language Server 和编辑器语言服务的语法、类型、补全、跳转与诊断，不建设自有 Python Parser/Compiler。

## 范围
- Python 语法高亮、缩进、格式化入口。
- Python LSP 的诊断、Completion、Hover、Definition、References。
- Markdown 与 frontmatter 编辑体验。
- 对 `@procedure`、`@node`、`@check` 和三个入口模块提供源码导航与上下文提示。
- 展示静态诊断来源、级别和文件/行列位置。

## 非目标
不开发 Python AST frontend 或自有 Compiler；不把 LSP 无诊断等同于 Runtime 正确；不把类型检查结果标记为 Skill 业务成功。

## 验收条件
- AC-003-01：Python 文件具备真实语言服务能力，且支持跳转/补全/诊断。
- AC-003-02：诊断包含来源、级别、文件和位置，点击可定位源码。
- AC-003-03：SKILL.md frontmatter 与 CA 入口文件的项目级提示可用。
- AC-003-04：语言服务不可用时显示明确降级状态，不伪造成功诊断。

## 依赖
编辑器选型与 DSH Client UI 宿主能力；在线部署时需由 Host 环境提供或接入受控语言服务。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立初始需求与 AC | 新仓初始化 | IR-002、IR-005；Issue #1 |
