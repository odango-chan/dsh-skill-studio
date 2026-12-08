# F00 DSH Platform Integration

> 版本：0.2.0 · 状态：DRAFT · 日期：2026-12-08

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

## F00.05 VS Code Desktop Host / DSH Chat（设计已确认，待实施）

> 本节描述 VS Code Desktop Extension 的宿主集成，与 F00.01～F00.04 的 DSH Cordis Plugin / Bundle Client 是不同宿主形态；不把两者的 UI API 或生命周期混为一谈。

### 现状与归属

- VS Code 扩展在 Secondary Side Bar 注册自己的 DSH Chat View，并在 Webview 中 iframe 加载真实 DSH Web UI。扩展负责 Host 发现/启动、Loopback Adapter、连接状态、主题同步和 View 生命周期；不重新实现 DSH Chat。
- 当前 Draft PR [#13](https://github.com/odango-chan/dsh-skill-studio/pull/13) / [#14](https://github.com/odango-chan/dsh-skill-studio/pull/14) 中，`vscode-extension/chat/shell.js` 仍包含连接状态 Header 及 Reconnect / Open Browser / Diagnostics 三个图标；`vscode-extension/package.json` 的 `view/title` 仍贡献三个对应的文字操作。它们是扩展外壳的重复控制，下一轮按 [Issue #16](https://github.com/odango-chan/dsh-skill-studio/issues/16) 收敛。
- 截图中 DSH iframe 内部的 Session 标题、Chat / Trajectory 等导航属于真实 DSH Web UI，不是 shell Header。只有在 DSH 提供正式、受支持的 compact/embed 配置或入口时才考虑精简；不得通过改写 iframe DOM、注入 CSS 或修改 DSH 上游来隐藏其原生必要控件。

### 目标交互

1. **已连接**：隐藏扩展自己的连接状态层，真实 DSH iframe 占满 Webview 的全部可用内容区域。
2. **连接中 / 启动中**：只在 DSH 内容区域显示轻量加载状态，不保留固定高度状态栏。
3. **连接失败 / 断开**：在同一内容区域显示错误原因与 Retry；不额外创建第二个状态区域。
4. **移除重复常驻操作**：删除 shell Header、状态圆点/连接文字和三个 shell 图标；删除 View Title 上的 Reconnect / Open Browser / Diagnostics 文字按钮。
5. **运维能力保留**：诊断、浏览器打开、重连、启动/停止仍通过 Command Palette 调用；错误态只保留与恢复直接相关的 Retry。
6. **不改变 DSH 主体**：保留 DSH 自己的 Session、Chat / Trajectory、模型/权限、工具调用和审批界面；扩展不复制、不裁剪 DSH 的业务 UI。

### 官方 Chat 与默认布局边界

- 扩展可以通过 `contributes.views[].visibility` 设置**自己贡献的 View** 的首次可见状态；DSH Chat View 应评估设置为 `visible`，并在干净 Profile / 新 Workspace 中实测。
- 该字段不能设置 Copilot / VS Code 官方 Chat View 的可见性。VS Code 没有向第三方扩展公开、稳定的“隐藏其他扩展单个 View”API。
- `workbench.secondarySideBar.defaultVisibility` 控制整个 Secondary Side Bar，会同时隐藏 DSH Chat，不满足目标；`chat.disableAIFeatures` 会禁用更大范围的 AI 功能，不采用。
- 用户可通过 VS Code 原生 View 菜单隐藏官方 Chat，VS Code 会记住用户布局。若没有受支持的自动化入口，提供一次性布局说明；不得 Patch Workbench、调用未公开内部命令或禁用 Copilot 全功能。

### 保持不变的集成契约

自动发现并复用用户已启动的 DSH Host；只停止扩展自己启动的 Host；保持 Loopback Adapter 的本地绑定和认证边界、HTTP / WebSocket 转发、主题同步、Session 恢复和 Webview 生命周期释放。外壳精简不得改变这些行为。

验收和实施范围见 [Issue #16](https://github.com/odango-chan/dsh-skill-studio/issues/16)。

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

2026-12-08 · 0.2.0 · 补充 VS Code Desktop DSH Chat 外壳、右侧空间、官方 Chat 可见性边界与验收要求（Issue #16）。
