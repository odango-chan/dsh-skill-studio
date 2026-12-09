# F07 Package Lifecycle

> 版本：0.1.2 · 状态：DRAFT · 日期：2026-12-04

关联需求见 [SR-008](../SR/SR-008-Package%E5%AF%BC%E5%85%A5%E5%AF%BC%E5%87%BA%E4%B8%8E%E7%A4%BA%E4%BE%8B.md)。

Package Explorer 的独立 VS Code Extension 边界见[架构设计](../architecture/package-explorer-extension.md)与 [Issue #23](https://github.com/odango-chan/dsh-skill-studio/issues/23)。

当前证据：新仓整包导入、导出和跨 Workspace 还原待验收。

## Package Explorer 与 Skill Package 边界

- Package Explorer 是 SKILL Studio 插件集中的独立 VS Code Extension；不是现有 DSH Client Plugin Bundle 的内部视图。
- 已安装的 Skill Package 是 Workspace 内的目录，目标根为 `.agents/skills/<name>/`；ZIP 仅是导入/导出传输形式。
- `SKILL.md` 是当前唯一冻结的包发现入口；frontmatter `name` / `description` 必填，`name` 与目录名一致。
- Python 源文件的具体入口路径、Package Manifest、语义版本字段和格式标识等待 ca-runtime-next #16 / 中央 Skill 契约接受；F07 不自行冻结。
- 导入只写入文件，不执行 Python、不运行测试、不安装 Python 第三方依赖。
- DSH 模式使用 Core Workspace Bridge 返回的权威 Skill roots；本地模式使用显式选定的 VS Code Workspace。不得全盘递归扫描或静默切换根目录。

## F07.01 最小模板与示例

用户从最小模板或示例创建包，预览目标路径与文件列表。已有同名包时先选择去向，空的可选目录无需创建。

## F07.02 目录 / ZIP 导入

目录或 ZIP 进入暂存校验，核对 SKILL.md、资源及目标路径。用户确认后提交；导入结束只建立文件，不执行 Python。单份 Schema 导入见 F04.02。

## F07.03 ZIP / 目录导出

导出选定包的源码、references、适用测试和资源，保留路径及二进制内容。在另一个 Workspace 重新打开，核对引用和固定依赖。

## F07.04 路径、冲突和资源完整性检查

展开前拒绝越界、重复目标与损坏条目。检查同名冲突并保留原包。外部固定依赖未解析时给出来源、版本及引用位置。

## 整包导入导出

在 Workspace 级操作中选择「导入 Skill 包」，从目录或 ZIP 进入文件清单预览；「导入资料」则以某个已有 Skill 为目标。遇到包名或路径冲突时展示冲突位置，允许重新选择目标或取消。导出从选中 Skill 发起，完成后给出产物位置及未能解析的外部依赖，支持在另一 Workspace 打开核验。

## 包文件的落盘边界

Host 为一次导入分配暂存目录，按条目校验规范化路径、重复目标、链接越界、大小限制和 SKILL.md 入口。完成全部检查后在同一文件系统发布新目录；已有包的替换使用版本保护，不能提供可恢复提交时要求换目标名称。导出时固定文件集合及版本，复制文本和二进制原件，变更时停止并报告冲突。以 F04 的含多文件 Schema 的 MAS 包执行导出、异地导入、引用重解三步校验。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。

2026-12-04 · 0.1.2 · 补充实现边界、数据流与验证路径。
