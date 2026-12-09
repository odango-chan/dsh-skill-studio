# SR-008：Package 导入导出与示例

> 版本：0.1.2 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-002、IR-007 · 设计依据：总体架构 §3、旧 Studio 功能迁移盘点  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F07 Package Lifecycle](../FD/F07%20Package%20Lifecycle.md)、[F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)。Package Explorer 独立 VS Code Extension 设计见[架构文档](../architecture/package-explorer-extension.md)与 [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23)。

## 目标
让 Python-native Skill Package 可以创建、导入、导出和跨 Workspace 搬运，并提供真实可打开的示例。

## Package 形态与边界

- 安装后的 Skill Package 是一个目录，目标位置为绑定 Workspace 的 `.agents/skills/<name>/`；ZIP 是传输形式，不是 Runtime 直接执行的包格式。
- 根目录必须有 `SKILL.md`；frontmatter 的 `name` / `description` 必填，`name` 与目录名一致。
- 不在本 SR 中引入新的 Package Manifest、语义版本字段或依赖 Lock。Python 源文件入口路径由 ca-runtime-next #16 / 中央 Skill 契约决定；未接受前不固定 `procedure.py`、`contract.py` 或 `when.py`。
- Package Explorer 是独立 VS Code Extension。DSH 模式通过 Core Workspace Bridge 访问权威 Workspace 和 Skill roots；本地模式通过 VS Code Workspace API。现有 DSH StudioHome 仅作为 Session 快捷入口。
- Skill Package 与外部 Dependency Package / Snapshot、Compiler Build Artifact 分开管理。导入到 `references/` 的 Schema 是包内资料；不得仅因文件类型相同就推断为外部依赖。
- 导入只执行安全文件校验和写入，绝不执行 Python、运行测试或安装依赖。


## 范围
- 从目录或 ZIP 导入 Skill Package。
- 导出为 ZIP 或可复制目录。
- 校验必需入口文件、路径安全、重复文件和资源完整性。
- 提供最小 Python-native Skill 模板和 file-transfer 示例。
- 保留可选 tests/fixtures，不将开发测试资源误当成 Runtime 入口。

## 非目标
不在 Studio 内构建/发布 Runtime Artifact；不实现 Publisher、签名或额外 Digest 平台；不强制创建未使用的 tools/lib/checks.py 目录。

## 验收条件
- AC-008-01：导入有效目录/ZIP 后，Package Explorer 显示正确文件树。
- AC-008-02：拒绝路径穿越、重复冲突和损坏 ZIP，并给出明确诊断。
- AC-008-03：导出后文件路径、文本内容和二进制资源完整。
- AC-008-04：模板只包含最小必需文件，不生成无意义空目录。
- AC-008-05：file-transfer 示例可打开，且测试/Runtime 状态如实标记。
- AC-008-06：导出包含业务 Markdown 与导入 Schema 的包，在新 Workspace 重新导入后，正文链接和选定 Schema 依赖仍解析到相同版本及内容；外部依赖缺失时给出定位。单独导入资料见 F04.02、AC-010-13。

## 依赖
SR-002 Workspace；Python-native Skill Package 规范。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 Package 可移植需求 | 避免 Skill 被锁死在 DSH Workspace | IR-002、IR-007；Issue #1 |
| 2026-12-03 | 0.1.1 | Codex | CA Mode | 补充资料移交验收条件 | 支持跨模型交付和资料导入 | IR-008、SR-008～010 |
| 2026-12-03 | 0.1.2 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
