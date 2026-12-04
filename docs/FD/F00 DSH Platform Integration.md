# F00 DSH Platform Integration

> 版本：0.1.3 · 状态：DRAFT · 日期：2026-12-04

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

## 插件接入与释放

[Client 注册入口](../../packages/skill-studio/src/client/index.tsx) 的 apply 已在 main 和 sidebar.panellist 注册同一面板，由 ctx.effect 管理生命周期。沿用 Panel 注入的 authorSession、remote 和 Slot。现有 [Host 入口](../../packages/skill-studio/src/host/index.ts) 只注册释放回调。后续的授权保存、导入和运行操作须由 Host 实现并通过 DSH 的受权通道暴露给 Client。卸载时取消文件观察、撤销该实例注册的处理器并释放临时资源。

现有 [面板测试](../../packages/skill-studio/tests/workspace.test.ts) 可验证注册和原生工具的声明。另用原生 Profile 安装后实际调用新入口，验证拒绝授权、卸载后调用失效、再次安装只处理一次请求。

## 左侧导航标识

![SKILL Studio 的明暗两套标识与小尺寸预览](assets/studio-identity.png)

使用[单色矢量母版](assets/studio-mark.svg)。圆角外框内左侧是源码输入符号，右侧是预览文本；中间分隔线与产品双栏呼应。左侧全局导航只放图形，悬停、键盘焦点与读屏名称均沿用 SKILL Studio。面板标题旁可以用同一图形配文字。CA 模式保留 DSH Preset 的显示位置。

当前 [StudioIcon](../../packages/skill-studio/src/client/index.tsx) 使用统一文件/代码 SVG 图标。接入时把母版的 viewBox、路径与 currentColor 直接渲染成 React SVG 元素，保持 sidebar.panellist 注册、原按钮的可访问名称和原生命中区域。图形用 20px，验收另查 16px 与 24px。外壳尺寸、焦点环与导航选中态服从 DSH，避免图片路径受 Pages 子路径影响。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。

2026-12-04 · 0.1.2 · 补充实现边界、数据流与验证路径。

2026-12-04 · 0.1.3 · 补齐首版客户端的视觉资产与 DSH 执行约定。
