# F03 Preview & Inspector

> 版本：0.4.0 · 状态：ARCHIVED DESIGN BASELINE · 日期：2026-12-10

关联需求见 [SR-002](../SR/SR-002-PythonSkill%E5%B7%A5%E4%BD%9C%E5%8C%BA%E4%B8%8E%E6%BA%90%E7%A0%81%E7%BC%96%E8%BE%91.md)。

当前证据：DSH Web / Cordis Client 使用官方 Document Preview；VS Code Desktop Markdown 使用内置 Markdown Preview，Issue #15 已关闭。领域 Custom Editor 试点仍 DEFERRED。

> 2026-12-04 整改（Bundle 0.2.0）：首版 Preview 已改为 DSH 官方 Document Preview，并删除自制 Markdown 解析器；可编辑缓冲驱动预览仍按后续章节设计。

## F03.00 DSH Web / Cordis Client 首版 Preview 选型与双栏宿主（已实现）

> 本节只描述 DSH Web / Cordis Client：Preview 使用 DSH 官方 Document Preview 与 DSH 原生 Dock。它不是 VS Code Desktop Extension 的 Markdown Preview 实现；后者见 F03.04。

- Preview 是 DSH 右侧栏的官方 `text` 类型 Tab（`@deepseek-ai/dsh-client-ui-sidebar-documentpreview`），由 `ctx.sidebarRight.openResource(address, { kind: 'text' })` 打开。Markdown、frontmatter、代码块高亮、相对图片、分页与自动刷新都由该官方组件提供；Studio 不解析 Markdown。
- 双栏来自原生 Dock 布局：Studio 先打开自己的 Source Tab，再 `ctx.sidebarRight.split(sourcePaneId)` 生成右侧 Pane，并用 `replaceTab` 把该 Pane 的默认 guide Tab 换成官方 Preview。两个 Pane 的顺序为 Source → Preview。固定 DSH 版本中，Session 级 Right Sidebar 仅在 Conversation 占据主工作区时挂载；若把 Source 放入全局 main panel，官方 Preview 就无法同时显示。故本阶段不采用“Source 在全局主面板、Preview 在右侧栏”的组合，也不修改 DSH 上游。Preview 是唯一提供原生 Workspace 文件树的 Pane，避免 Source 与 Preview 各自出现一套导航入口。
- 官方右侧栏正常宽度约为视口的 45%，其中两个 Pane 各占一半，窄窗口下可能偏窄。打开 Skill 时保持 DSH 正常布局，不由 Studio 自动全屏，也不使用定时延迟切换。窄视口下 DSH 自身可能按响应式规则自动全屏，这属于宿主行为。需要更宽的双栏工作区时，用户在 Source 工具栏点击“展开 Studio”，由 Source 获得焦点后调用公开的 `commandTarget` / `toggleFullscreen`；退出仍使用 DSH 原生全屏控件。
- 两个 Pane 用同一 Session 文件地址驱动。Preview 导航（原生文件树、行引用）时，Studio 订阅公开的 `ctx.sidebarRight.openTabs`，仅接受本 Studio 创建并记录的 `previewTab`，再更新本 Studio 的 `sourceTab`。两个 Tab ID 与 Pane hint 通过插件自己的版本化 Session 键持久化；重载后只恢复仍存在且 kind 匹配的 Tab。缺少或关闭 Preview 时不回退到 Session 中最后一个 `text` Tab；重建时新建独立 Preview，不替换用户已有文档。防止自触发使用同步标志。
- 所有 Tab 都按 Session 存储：切换 Session 后右侧栏显示该 Session 自己的 Tab，Studio 不跨 Session 共享布局或文件状态。
- 固定版本限制：官方 Document Preview 的 MarkdownBody 没有提供 `openFile` delegate，因此本版本的 Preview 不暴露相对文件链接导航；这不代表 DSH 整个 Markdown 渲染体系不支持本地链接。Studio 不另写链接改写器；Workspace 文件切换使用官方 Preview 文件树，相对引用目标仍可从 Source 原文读取。

## F03.01 DSH Web / Cordis Client Markdown Preview

选择 Markdown 后，在右栏渲染当前文档；编辑后使用同一缓冲区内容更新预览。测试时核对标题、段落和相对链接。

## F03.02 当前 Source 的只读派生视图

Inspector 跟随当前 Source 和版本。类型不支持或资源缺失时显示具体原因，预览交互不会写入源文件。

## F03.03 DSH Web / Cordis Client 固定双 Pane 布局（不增加第三个 Studio 编辑栏）

Source 在左、Preview 在右。文件导航与 Agent Chat 使用 DSH 原生侧栏。切换文件、聊天与预览时保留编辑内容。

> 这是当前 DSH Web / Cordis Client 的宿主布局约束，不是所有宿主的全局规则。VS Code Desktop Extension 不强制双栏，遵循 F03.04 的源码优先、按需预览模式。

## F03.04 VS Code Desktop Extension：源码优先、按需预览（Markdown 已实现；Custom Editor DEFERRED）

### 默认编辑行为

- 打开支持预览的文件时，默认仍使用 VS Code 原生 **Text Editor**；不自动打开预览、不自动创建第二个 Editor Group。
- Markdown / SKILL.md 使用 VS Code 内置 Markdown 扩展提供的 Open Preview to the Side（markdown.showPreviewToSide）操作；默认仍为 Text Editor，不自动打开预览。
- 非 Markdown 文件不显示虚假的 Markdown Preview 入口；未来领域 Custom Editor 必须通过明确的资源类型和 Reopen Editor With 按需提供。布局、Editor Group、标签和宽度由 VS Code 管理。
- 用户可通过 VS Code 原生 `View: Reopen Editor With...` 回到 Text Editor 或选择当前资源已注册的其他编辑器。

### 按文件类型选择预览实现

1. **Markdown / SKILL.md / Reference.md**：优先使用 VS Code 内置 Markdown Preview；只通过 `contributes.markdown.previewStyles` 注入 SKILL Studio 样式，不自建 Markdown Parser / Renderer。
2. **YAML / JSON / OpenAPI**：默认源码编辑。只有当领域结构视图能提供明确增益时，才注册可选 Custom Editor；不能仅因文件可视化就强制预览。
3. **SKILL 结构 / Schema / Package / Procedure Flow**：先验证是否确实需要领域视图。文本资源优先评估 `CustomTextEditorProvider` 并以 VS Code `TextDocument` 为唯一数据源；只读或非文本资源按数据模型评估 `CustomReadonlyEditorProvider`。
4. **临时分析结果**：只有不对应持久文件资源、也不需要进入 Reopen Editor With 时，才考虑 `WebviewPanel`。WebviewPanel 不等同于 Custom Editor。

### 稳定 API 与非目标

- Markdown 预览复用 VS Code 内置 Markdown 扩展的 editor/title 贡献；本扩展不重复注册 Preview 命令或菜单，只通过 `contributes.markdown.previewStyles` 提供样式。
- 自定义文件编辑器通过 `contributes.customEditors` 注册，使用 `priority: "option"` 保留 Text Editor 为默认选项。
- Markdown Editor 的 Breadcrumbs 编辑器类型下拉属于 Markdown 专属实验性 UI，不作为扩展稳定 API 依赖。我们的自定义预览选择依靠 Custom Editor + Reopen Editor With。
- 不自建编辑器标签栏、Editor Group、分栏管理器、通用 Preview Framework 或第三栏；不 Patch VS Code Workbench。
- DSH Web / Cordis Client 的官方 Document Preview 与本节 VS Code 内置 Markdown Preview 是两种不同宿主能力，不得混用 API 或宣称一套实现覆盖两端。

### 数据与生命周期要求

- 源码 / VS Code TextDocument 是唯一事实来源；Preview 默认只读，不维护第二份业务数据。
- 预览必须读取当前未保存 buffer；监听文档变化并刷新。异步渲染携带资源身份和版本/编辑序号，丢弃过期结果。
- 解析错误应显示明确原因和可用的行列位置，不静默显示旧结果、不修改源码。
- 正确处理外部文件变化、文档关闭、编辑器切换、Webview dispose 和事件监听释放。
- 主题、键盘导航、无障碍名称和 VS Code 原生编辑器行为必须保持一致。

### 建议试点与验收

**已完成的首个切片：** VS Code 1.149.0 内置 Markdown Preview 已在真实 Desktop 验收：默认 Text Editor、按需 Preview to Side、未保存内容实时刷新、关闭后恢复单编辑器、非 Markdown 无入口；Issue #15 已关闭。**仍延期：** SKILL 结构 / Schema / Package / Procedure Flow 的 Custom Editor 试点没有实施，不得宣称已完成；未来应在新仓库单独立项并通过真实 Desktop 验收。

## 工作区布局与键盘操作

以下是目标布局设计稿，使用示例内容。最左侧属于 DSH Explorer。Studio 主区从 Source 标签开始，左栏编辑、右栏只读；原生会话从 DSH 侧栏进入。

![MAS 工作区设计：Explorer 选择 SKILL.md，左栏显示 Markdown，右栏渲染同一文档](assets/workbench.png)

| 用户操作 | 界面结果 |
|---|---|
| 选择 Markdown 或点击包内引用 | 路径和活动标签更新，右栏按同一文件、同一缓冲区版本刷新。缺失引用显示目标相对路径。 |
| 选择 Python 或 Schema | 右栏显示适用的符号、契约引用或诊断。尚无可展示内容时显示原因，并保留源码。 |
| 打开或收起原生会话 | 保留活动文件、修改内容和预览位置。窄窗口优先收起原生侧栏，主区可调分隔线，源码允许横向滚动。 |
| 使用键盘 | 树支持方向键和回车；Tab 可到达源文件、预览链接和工具栏。对话框约束焦点，取消后返回触发控件。状态含文字，颜色只作辅助。 |

走查时编辑一个尚未保存的标题，核对右栏更新；随后从预览进入引用文件再返回，核对原缓冲区与光标位置。

## 双栏渲染与定位

由同一个活动文档状态驱动左右两栏。左栏更新缓冲后产生新编辑序号。右栏按文件类型选择 Markdown 渲染、Schema 引用视图或源码信息；异步渲染携带文件身份和编辑序号，过期结果丢弃。切换「检查结果」时保持编辑器实例和滚动位置，以当前 Skill 和候选快照查找关联结果。

Markdown 按活动文件所在目录解析相对链接，经 Host 校验后复用 Explorer 的打开文件操作。渲染器关闭脚本和原始可执行 HTML。依赖文件缺失时保留当前预览并显示解析目标。验收从未保存的 SKILL.md 点击 references/ 链接再返回，核对标题、光标和未保存标志。

## 首版视觉与 DSH 实施交接

> 2026-12-04：本节保留为首版视觉参考；其中“自制主面板 + 自写 Markdown 渲染”的实施描述已被 Bundle 0.2.0 的原生右侧栏方案取代（见 F03.00）。Logo、配色、字体与尺寸约定仍有效。

**首个可运行切片**是 DSH 内的只读工作区。用户从左侧标识打开 Studio，在 DSH 导航选择当前 Workspace 里的 Skill，主区左栏显示真实文件内容，右栏同步预览。先用仓库已有的 ca-author-echo 和 ca-author-transfer 样例验收，MAS 设计图用于后续作者流程。固定样例即可跑完首屏流程，无需模型凭据。Schema 导入、生成、运行和写入晋级分别按 F04/F06 的能力开放。

| 部位 | 首版约定 |
|---|---|
| Logo 与图标 | 左侧和标题共用 [F00 的 SVG](assets/studio-mark.svg)。文件夹、文件、折叠、关闭等操作沿用 DSH 原生图标、提示与键盘行为。 |
| 配色 | 优先使用当前 DSH 主题的正文、背景、边框、焦点与语义色。Studio 局部浅色后备值为背景 #F4F7F5、正文 #193C39、强调 #176456；深色为 #192521、#E8F2ED、#A2E3C8。只在选中项、链接和焦点使用强调色，错误同时给出文字。 |
| 字体与间距 | 继承 DSH UI 字体，源码用宿主等宽字体；正文 14px，路径和状态 12px，主标题 18px。间距按 4/8/12/16/24px，工具栏与文件行采用宿主密度。 |
| 尺寸与适配 | 主区初始左右等宽，允许调整。1280×800 展开 DSH 文件导航验收，900×640 收起侧栏后验收。长路径可折叠并能读取全名，长代码在自身区域滚动。 |
| 首屏与异常 | 未选文件时显示选择入口；读取中显示当前文件；空 Workspace 提示扫描位置；读取失败保留导航并可重试。选中 SKILL.md 时预览 Markdown，其他文本可展示只读文件信息。数据来自当前 Session。 |

**交给 DSH 的执行任务**

1. 从包含本设计和 SVG 的修订创建实现分支。使用 Bundle 固定的 DSH 0.2.2-rc.5 及 正式 Pages 工作流指定的 Node/pnpm 版本，先跑现有面板测试。由 DSH 使用者在可写 Workspace 打开仓库，有权安装这些固定依赖。提交远端 PR 需要对应仓库写权限。
2. 先接 F00 的 PanelIcon，再改 [Client 的入口与 Source Tab](../../packages/skill-studio/src/client/SourceTab.tsx)。保留 `sidebar.panellist` 入口和已有文件读取逻辑。文件导航沿用 DSH 原生 `sidebar.files.navigator`，Preview 使用官方 Document Preview；验收包含渲染位置，主编辑区只含 Source、Preview 两栏。
3. 将同一次读取的文件身份、版本和内容交给两栏。确认固定版本能从插件取得的 Markdown 渲染入口，覆盖相对链接和安全渲染；入口不可用时在实现稿记录选用的渲染器及验证。首次打开、切换 Skill、切换 Session 和快速点击两个文件都要验证。查看代码与文档无需启动 Python 或 Runtime。
4. 保留 [面板契约测试](../../packages/skill-studio/tests/workspace.test.ts) 和 [现有浏览器 smoke](../../tools/pages/smoke.mjs) 的发现与读取覆盖；布局改变时按真实无障碍名称定位。增加点击左侧图标→选择 echo 的 SKILL.md→核对源码与预览→切换 transfer 的 manifest.json 的断言。保存明暗两种主题的实机截图，另存窄屏、空态或读取错误截图。
5. 用 [原生 Profile smoke](../../tools/pages/native-plugin-smoke.mjs) 验证安装、打开、卸载。交付实现提交、与该提交一致的可启动预览或运行产物、浏览器截图、检查结果和仍未开放的操作。设计图和现有 Pages 仅供对照；验收查看本次实现产物。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。

2026-12-04 · 0.1.2 · 补充实现边界、数据流与验证路径。

2026-12-04 · 0.1.3 · 补齐首版客户端的视觉资产与 DSH 执行约定。

2026-12-04 · 0.2.0 · 首版 Preview 改为官方 Document Preview，记录原生 Dock 双栏、全屏呈现、双向同步与相对链接限制。

2026-12-04 · 0.2.1 · 全屏改为用户显式操作；Preview 成为唯一文件树入口；补充 Tab 所有权与用户普通文档保护规则。

2026-12-08 · 0.3.0 · 区分 DSH Web / Cordis Client 官方 Document Preview 与 VS Code Desktop 源码优先、按需预览；明确稳定 API、Custom Editor 边界和验收要求（Issue #15）。

2026-12-10 · 0.4.0 · 刷新 VS Code Markdown Preview 的真实 GUI 验收状态；将领域 Custom Editor 明确标记为 DEFERRED。
