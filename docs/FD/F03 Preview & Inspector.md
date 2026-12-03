# F03 Preview & Inspector

> 版本：0.1.0 · 状态：DRAFT · 日期：2026-12-03

关联需求见 [SR-002](../SR/SR-002-PythonSkill%E5%B7%A5%E4%BD%9C%E5%8C%BA%E4%B8%8E%E6%BA%90%E7%A0%81%E7%BC%96%E8%BE%91.md)。

当前证据：已有只读浏览 POC。可编辑 Source 驱动的实时 Preview 待验收。

## F03.01 Markdown Preview

选择 Markdown 后，在右栏渲染当前文档；编辑后使用同一缓冲区内容更新预览。测试时核对标题、段落和相对链接。

## F03.02 当前 Source 的只读派生视图

Inspector 跟随当前 Source 和版本。类型不支持或资源缺失时显示具体原因，预览交互不会写入源文件。

## F03.03 固定双栏布局（不增加第三个 Studio 编辑栏）

Source 在左、Preview 在右。文件导航与 Agent Chat 使用 DSH 原生侧栏。切换文件、聊天与预览时保留编辑内容。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。
