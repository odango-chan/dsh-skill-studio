# SKILL Studio on DeepSeek Harness

**SKILL Studio 是运行在 DSH 上的 Skill 创建、浏览、编辑、维护和验证工作台。CA 模式是 DSH 原生 Agent Preset，不是第二个 Studio 产品或独立 Agent Runtime。**

- [既有能力盘点](docs/design/00-existing-capability-inventory.md)
- [产品与功能重组方案](docs/design/01-product-functional-reorganization.md)
- [功能级详细设计（FD）总索引](docs/FD/FD%20总索引.md)
- [总体架构](docs/architecture/总体架构.md)
- [SR 总索引](docs/SR/SR%20总索引.md)
- [当前 POC 与验收边界](docs/architecture/DSH-Web-POC.md)

## 首版 TypeScript 客户端（只读，原生右侧栏）

正式产品从 `packages/skill-studio` 的 TypeScript 入口开始构建；`poc/` 与旧
`ca-skill-studio-demo` 不作为产品代码来源，仅作为行为与样例参考。

- 左导航 **SKILL Studio** → 当前 Session 的 Workspace：入口面板列出 Skill，进入
  Session 工作区后在 DSH 原生右侧栏中打开 Studio。
- **Source** 是右侧栏原生 Tab + 只读 **CodeMirror 6**（Markdown 与 YAML
  frontmatter、YAML、Python 语法高亮），Pane、Tab、分隔线与全屏全部来自 DSH 的
  Dock 布局；**Preview** 是同一 Dock 右侧 Pane 中官方 **Document Preview** 的
  `text` Tab，不再维护自制 Markdown 渲染器。
- 文件导航复用官方 `sidebar.files.navigator` / `sidebar.files.navigator.toggle`
  Component Factory；文件读取使用 `workspaceFiles.read` 并校验版本。
- 两个 Pane 用同一文件地址同步；官方 Preview 自行导航时通过公开的
  `ctx.sidebarRight.openTabs` 跟随。固定版本限制：官方 Markdown 渲染器只把
  HTTP(S) 链接渲染为可点击链接，相对引用在 Preview 内不可点击（BLOCKED，未另写
  解析器），文件切换使用原生文件树。
- 本版只读：保存、Schema 导入、Python LSP、模型生成、Runtime 与 Procedure
  晋级不在范围内。

详见 [客户端说明](packages/skill-studio/docs/DETAIL.md) 和
[docs/evidence](docs/evidence/README.md)。

构建、安装与验收：

```sh
pnpm install
pnpm typecheck && pnpm test && pnpm build
# DSH → Plugins → Add plugin → 选择 packages/skill-studio 绝对路径
```

实机证据：[docs/evidence](docs/evidence/README.md)。

## 当前实现状态（2026-12-04）

**当前 main：** f39f2b749abb28eeb6fb70ff905efec720f8e1ca

| 能力 | 当前状态 | 证据 |
|---|---|---|
| 首版只读 TypeScript 客户端 | 实现完成：原生右侧栏 CodeMirror Source + 官方 Document Preview，隔离原生 DSH Web Profile 浏览器验收 | `packages/skill-studio`；[证据](docs/evidence/README.md) |
| DSH Host / Client / Bundle | POC 已合入 | [PR #4](https://github.com/odango-chan/dsh-skill-studio/pull/4) |
| CA 模式 Agent Preset | POC 已合入；原生 Profile smoke 验证 Preset 注册 | [PR #5](https://github.com/odango-chan/dsh-skill-studio/pull/5) |
| Workspace Skill 发现与只读浏览 | POC 已合入；使用 DSH 原生 workspaceFiles.list/read | [PR #5](https://github.com/odango-chan/dsh-skill-studio/pull/5) |
| DSH Web Worker 静态预览 | GitHub Pages 已部署 | [main Run #47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788) |
| 完整源码编辑、保存和冲突处理 | 尚未实现 / 验收 | [Issue #3](https://github.com/odango-chan/dsh-skill-studio/issues/3) |
| 真实模型驱动的 CA 多文件创作闭环 | 尚未完成端到端验收 | [Issue #3](https://github.com/odango-chan/dsh-skill-studio/issues/3) |
| Python Editor LSP、ruff、pytest、Runtime 集成 | 设计阶段 | SR-003 / SR-006 |
| Hosted DSH Web 与服务端 Workspace 持久化 | 设计阶段，未部署 | [部署蓝图](deploy/README.md) |
| Skill 目录 / ZIP 导入导出 | 设计阶段 | SR-008 |

PR #5 的最终 PR Head 89fb9b7fd882c9dad477232d7955e039896794f7 对应工作流 [#47063200785](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47063200785) 成功。合入 main 后，手动工作流 [#47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788) 的 Preview、Pages Artifact、Deploy 三个 Job 均成功。

**重要边界：** Pages 当前托管的是静态 DSH Web Worker 预览，不能等同于完整 Hosted DSH Web。当前 Skill 浏览是只读 POC，不是完整 Package Explorer / Source Editor。Issue #3 仍 OPEN；完整 SR 验收没有因 POC 合入而自动通过。

## 固定技术基线

- **DSH POC：** 0.2.2-rc.5，commit 9c2670d3bce5275e0d1610272958121af87787bb。当前 POC workflow 与 CA Author Bundle 以此版本为准；升级必须重新验证插件生命周期、Workspace Remotes 和 Worker 预览。
- **CA Runtime Next：** 当前参考 main@c006e773e8105eb608685bee65b8e94b13cc0992。Runtime 已有可测试的 Python-native prototype；目前没有 CLI、Resolver、生产 Host/Provider 集成或 OS 级沙箱。
- **旧 Studio Demo：** odango-chan/ca-skill-studio-demo 只作为既有功能和实现经验的来源。新产品不复制其 CA-SL YAML Compiler、旧 Procedure Designer 或自建 AI Patch 工作流。

## 产品边界

- DSH 拥有 Agent、Session、Workspace、原生工具、权限审批、Chat、Agent Preset 和插件生命周期。
- Studio 拥有 Skill Explorer、源码工作区、Preview、语言服务集成、诊断展示、Package 导入导出和示例体验。
- CA 模式使用 DSH 原生 Agent Preset 与作者知识、任务提示词和语义工具，目标是从少量提示词生成规范 SKILL.md，并按需生成、验证和维护 Python Procedure；详细设计见 F04。
- 动态执行按本次请求生成临时 Python；确定性执行直接运行已验证的持久 Procedure；将临时实现固化为 Procedure 是独立的用户确认操作。
- Source 是唯一可编辑真源；Preview 是只读派生视图。
- Studio 主编辑区固定为左 Source、右 Preview 两栏；Workspace Explorer 和 Agent Chat 使用 DSH 原生侧栏，不增加第三个 Studio 编辑栏。
- 不建设第二套 Agent Loop、文件系统、Diff Patch、Compiler、Runtime 或 Procedure 图形编辑器。

## 在线部署

GitHub Pages 仅用于静态 DSH Web Worker 预览和文档。完整在线产品需要 Hosted DSH Web、受控反向代理、服务器侧 Workspace 持久化、凭据隔离、备份、重启恢复和升级/回滚验收。当前尚未部署完整 Hosted DSH Web。

## 当前设计入口

- [既有能力盘点](docs/design/00-existing-capability-inventory.md)：旧 Demo 功能、当前 POC、证据和逐项处置。
- [产品与功能重组](docs/design/01-product-functional-reorganization.md)：产品边界、功能域、双栏交互、CA Mode 和阶段计划。
- [功能树与需求追踪](docs/治理/功能树与需求追踪基线.md)
- [IR / FD / SR 追踪](docs/IR/IR%20总登记册.md) · [FD 总索引](docs/FD/FD%20总索引.md) · [SR 总索引](docs/SR/SR%20总索引.md)
- [IR / SR 总索引](docs/SR/SR%20总索引.md)
- [在线部署蓝图](deploy/README.md)
