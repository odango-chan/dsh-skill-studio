# SR-002：Python Skill Workspace 与 Source-first 编辑

> 版本：0.1.1 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-002 · 设计依据：总体架构 §3；旧 Studio 功能迁移盘点  
> 目标仓：odango-chan/dsh-skill-studio

## 目标
为 Python-native Skill 提供真实文件 Workspace 和 Source-first 编辑体验，`SKILL.md` 与 `scripts/*.py` 是权威源码。

## 范围
- Package Explorer：Skills、资源目录和文件。
- 编辑 `SKILL.md`、`scripts/when.py`、`scripts/contract.py`、`scripts/procedure.py`。
- 可选目录按需显示：`schemas/`、`references/`、`assets/`、`scripts/tools/`、`scripts/lib/`、`tests/`、`evals/`。
- 文件创建、重命名、删除、保存、外部变更检测、冲突保护。
- 保留双栏 Source / Preview，Agent 使用侧边栏/原生会话。

## 非目标
不创建空的固定目录；不把 Python Procedure 转换成 YAML；不以 Preview 作为可写真源；不负责 ZIP/目录导入导出（由 SR-008 负责）；不恢复第三栏或 Workbench/Console 模式切换。

## 验收条件
- AC-002-01：可创建/打开包含 SKILL.md 与 scripts 入口的 Skill Package。
- AC-002-02：可编辑并保存 Python/Markdown 源文件，重开后内容一致。
- AC-002-03：外部修改或版本冲突能被检测，未确认时不覆盖用户修改。
- AC-002-04：Package Explorer 与 Workspace 实际文件路径一致；新建、重命名和删除操作准确反映到源文件系统。

## 依赖
DSH Workspace/文件访问 API；Python-native Skill 包结构以 ca-runtime-next 固定设计为准，后续版本变化须显式评估。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立初始需求与 AC | 新仓初始化 | IR-002、IR-007；Issue #1 |
| 2026-12-02 | 0.1.1 | GPT-6.2（ChatGPT） | 范围、AC | 去除 Package 导入导出与服务端重启持久化验收 | 分别归 SR-008 与 SR-007 | IR-002；SR-007、SR-008 |
