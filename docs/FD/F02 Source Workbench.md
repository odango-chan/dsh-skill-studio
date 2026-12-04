# F02 Source Workbench

> 版本：0.1.2 · 状态：DRAFT · 日期：2026-12-04

关联需求见 [SR-002](../SR/SR-002-PythonSkill%E5%B7%A5%E4%BD%9C%E5%8C%BA%E4%B8%8E%E6%BA%90%E7%A0%81%E7%BC%96%E8%BE%91.md)。

当前证据：编辑、保存和缓冲区冲突处理待实现和验收。

> 2026-12-04 整改（Bundle 0.2.0）：首版只读 Source 已按原生右侧栏 Tab 实现并通过实机验收，编辑能力仍按本文件后续章节设计。

## F02.00 首版只读 Source 的宿主模型（已实现）

Source 不再是 Studio 自制主面板中的 `<pre>`，也不维护自己的可调分栏：

- 实现为右侧栏 Tab 类型 `@odango-chan/dsh-skill-studio/source`（kind `skill-studio-source`），通过 `ctx.sidebarRightTabs.register` + `sidebar.right.pane.tab` / `sidebar.right.pane.tab.title` 两个原生座位注册。Pane、Tab、分隔条、全屏与关闭全部属于 DSH 的 Dock/Tab 布局。
- Tab 内容为只读 CodeMirror 6：Markdown（含 YAML frontmatter）、YAML、Python 语法高亮；颜色读取 DSH 主题 token，浅/深色切换不重挂编辑器。行号、选择与复制可用，不写入文件。
- 文件的读取复用 `remote.workspaceFiles.read`，按页读取并拒绝跨版本混读；读取版本变化或点击原生刷新时重读。相对路径直接交给 Session 的 Workspace 解析，不再由 Studio 自行拼接绝对路径。
- 文件导航复用官方 `sidebar.files.navigator` 与 `sidebar.files.navigator.toggle` Component Factory，渲染在 Source Tab 的 `data-files-navigator-row` 行内；打开文件由 Studio 的 `onOpen` 转给 `ctx.sidebarRight.openResource`，树、搜索、隐藏项与自动定位行为属 DSH。
- Source Tab 类型以 `canOpen` 只认领 Studio 自己发起的地址，其他插件或 Chat 打开 Markdown 时仍走官方 Document Preview。

## F02.01 SKILL.md / Python / 资源文件编辑

选择文件后，左栏建立与 Workspace 路径绑定的文本缓冲区。Markdown、Python 和可编辑文本资源写回原文件。

## F02.02 保存、dirty state、Undo / Redo

输入后显示未保存标记，撤销/重做作用于当前缓冲。保存时带上读取版本；重开后核对落盘内容。

## F02.03 文件版本、外部变更和冲突保护

监听外部变更。干净缓冲直接刷新，存在本地修改时保留两侧内容并要求用户处理；版本失效时拒绝静默覆盖。

## F02.04 多文件切换与源码定位

文件切换保留未保存内容。从诊断或轨迹跳转时校验版本和可用位置，失效时提示重新定位。

## 编辑与保存反馈

文件标签显示相对路径；编辑后加未保存标记，保存期间显示进度，服务端确认后清除标记。保存失败保留输入。在外部版本变化且本地有修改时，于编辑器顶部展示「查看磁盘版本」「保留当前编辑」，显示两侧版本并要求用户决定后再写入。关闭含未保存内容的标签时提供保存、放弃、返回。

## 编辑器数据与保存协议

每个打开文件维护相对路径、基准文本、Host 文件版本、当前缓冲区和本地编辑序号。Source、Preview 和 LSP 订阅同一缓冲区。未修改状态按当前文本与基准文本比较。进入编辑态前须获得可完整往返的原文，保留 BOM、行尾和末尾换行；POC 的按行预览拼接结果缺少这些保证。未取得完整文本的文件只允许预览。

| 时点 | Client | Host |
|---|---|---|
| 打开 | 记录完整文本和文件版本 | 从已绑定的 Workspace 读文件，返回同一快照的内容与版本 |
| 保存 | 固定此刻缓冲内容、编辑序号与期望版本，同一文档串行保存 | 重新校验身份、规范化路径和权限，委托 DSH 文件后端以版本保护写入 |
| 成功返回 | 将本次送出的文本及返回版本设为新基准；等待期间继续输入的内容仍保留为未保存 | 返回实际写入版本，由文件观察通知其他视图 |
| 版本失效 | 保留当前缓冲与基准，读取新的磁盘版本供比较，用户处理后按新版本再保存 | 返回冲突和当前版本 |
| 响应丢失 | 重读目标并比较送出的快照；结果有歧义时进入冲突处理 | 避免无条件重放旧写入 |

回归用例覆盖编辑过程中保存返回、Agent 同时写同一文件、拒绝权限、窗口切换、CRLF 与末尾空行。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。

2026-12-04 · 0.1.2 · 补充实现边界、数据流与验证路径。

2026-12-04 · 0.2.0 · 首版只读 Source 改为原生右侧栏 Tab + CodeMirror 6，记录宿主模型与官方导航复用。
