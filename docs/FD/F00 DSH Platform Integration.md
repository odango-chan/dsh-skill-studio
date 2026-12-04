# F00 DSH Platform Integration

> 版本：0.1.1 · 状态：DRAFT · 日期：2026-12-04

关联需求见 [SR-001](../SR/SR-001-DSH%E6%8F%92%E4%BB%B6%E5%AE%BF%E4%B8%BB%E9%9B%86%E6%88%90.md)。

当前证据：PR #4/#5 已验证 Bundle 安装、注册和卸载。版本不匹配的拒绝行为待验收。

## F00.01 Cordis Plugin / Bundle / Host / Client

管理员在指定 Profile 安装外部 Bundle。Host 注册服务，Client 挂载界面。加载前校验固定 DSH 版本，失败时指出不兼容版本。

## F00.02 DSH Slot 与插件生命周期

打开 Studio 导航项应到达同一面板。停用或卸载时释放 Slot、监听器和 Host handler，再次安装后只出现一个入口。

## F00.03 CA Mode Agent Preset

在 Settings 中可见 CA 模式，原生会话选择后进入 F04 的作者入口。安装验收检查注册与卸载，真实作者任务另见 F04。

## F00.04 DSH 原生 Session / Workspace / Permission / Tools

面板和 Agent 使用同一 Session 与 Workspace。文件工具沿用 DSH 权限和审批，拒绝后展示原生结果。

## 界面入口

用户在 DSH 的插件设置中安装 Bundle，从原生导航打开 SKILL Studio，在会话的 Preset 选择器切换「CA 模式」。这三个操作分别留下安装结果、当前工作区和当前会话模式。安装失败时留在插件设置并显示 Host 返回的原因。卸载后移除 Studio 导航项和面板。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。
