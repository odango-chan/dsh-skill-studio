# SR-001：DSH Plugin / Host-Client 集成

> 版本：0.1.0 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-001 · 设计依据：总体架构 §2；ADR-0001  
> 目标仓：odango-chan/dsh-skill-studio

## 目标
建立可由 DeepSeek Harness 安装和加载的 Skill Studio Plugin/Bundle，复用 DSH Agent、Session、Tool、Workspace 和 UI Slot 扩展机制。

## 范围
- 固定 DSH API 基线并建立 Host / Client package 结构。
- 提供 `dsh-skill-studio` Bundle manifest 与 Cordis patch。
- 注册 Studio 导航/工作区 UI Slot，不修改 DSH 核心。
- 建立插件启停、卸载和错误诊断的最小验证。

## 非目标
不实现通用 Agent Loop；不复制 DSH Session、Tool、Workspace 或权限系统；不将 CA Skill Runtime 当成 DSH Agent；不承诺兼容未来所有 DSH 版本。

## 依赖
DSH 0.2.3-alpha.3 / commit `841f76d3c51966375ebed9b25512ebce4ac02079` 作为首轮研究基线。DSH 处于 Developer Preview；API 破坏性变化按显式升级处理。

## 验收条件
- AC-001-01：插件包按 DSH 官方 Bundle 结构安装到指定 Profile，安装与卸载可复现。
- AC-001-02：Host half 与 Client half 分别加载，dispose 后无残留 Slot/handler。
- AC-001-03：Studio UI 通过 DSH 官方 Slot 扩展点显示，不修改 Harness 核心。
- AC-001-04：固定 DSH 版本上完成真实 Web UI 浏览器验收，记录 DSH/Plugin SHA、环境和结果。
- AC-001-05：DSH 版本不匹配时明确报错/拒绝启动，不静默兼容未知 API。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立初始需求与 AC | 新仓初始化 | IR-001；Issue #1 |
