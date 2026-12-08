# SKILL Studio on DeepSeek Harness

**SKILL Studio 是运行在 DSH 上的 Skill 创建、浏览、编辑、维护和验证工作台。CA 模式是 DSH 原生 Agent Preset，不是第二个 Studio 产品或独立 Agent Runtime。**

- [既有能力盘点](docs/design/00-existing-capability-inventory.md)
- [产品与功能重组方案](docs/design/01-product-functional-reorganization.md)
- [功能级详细设计（FD）总索引](docs/FD/FD%20总索引.md)
- [总体架构](docs/architecture/总体架构.md)
- [SR 总索引](docs/SR/SR%20总索引.md)
- [当前 POC 与验收边界](docs/architecture/DSH-Web-POC.md)

## 首版 DSH Web / Cordis TypeScript 客户端（只读，原生右侧栏）

正式产品从 `packages/skill-studio` 的 TypeScript 入口开始构建；Host、TypeScript
Client、CA Mode Agent Preset 与 `ca-skill-author` 统一在这个 Bundle 中。

- 左导航 **SKILL Studio** → 当前 Session 的 Workspace：入口面板列出 Skill，进入
  Session 工作区后在 DSH 原生右侧栏中打开 Studio。
- **Source** 是右侧栏原生 Tab + 只读 **CodeMirror 6**（Markdown 与 YAML
  frontmatter、YAML、Python 语法高亮）；Pane、Tab、分隔线与全屏全部来自 DSH 的
  Dock 布局。**Preview** 是同一 Dock 右侧 Pane 中官方 **Document Preview** 的
  `text` Tab，不再维护自制 Markdown 渲染器。
- 文件导航复用官方 `sidebar.files.navigator` / `sidebar.files.navigator.toggle`
  Component Factory；文件读取使用 `workspaceFiles.read` 并校验版本。
- 两个 Pane 用同一文件地址同步；官方 Preview 自行导航时通过公开的
  `ctx.sidebarRight.openTabs` 跟随。固定版本限制：官方 Markdown 渲染器只把
  HTTP(S) 链接渲染为可点击链接，相对引用在 Preview 内不可点击（BLOCKED，未另写
  解析器），文件切换使用原生文件树。
- 本版只读：保存、Schema 导入、Python LSP、模型生成、Runtime 与 Procedure
  晋级不在范围内。

构建、安装与验收：

```sh
pnpm install
pnpm typecheck && pnpm test && pnpm build
# DSH → Plugins → Add plugin → 选择 packages/skill-studio 绝对路径
```

实机证据：[docs/evidence](docs/evidence/README.md)；实现说明：
[packages/skill-studio/docs/DETAIL.md](packages/skill-studio/docs/DETAIL.md)。

## 当前实现状态（2026-12-04）

**单一产品源码**：`packages/skill-studio/`。Host、TypeScript Client、CA Mode Agent Preset 和 `ca-skill-author` 已集中在这个 Bundle，构建产物统一为 `lib/`。旧 POC 实现已从工作树清理，历史仍可通过 Git 查询。

- [PR #7](https://github.com/odango-chan/dsh-skill-studio/pull/7)：功能设计已合入。
- [PR #8](https://github.com/odango-chan/dsh-skill-studio/pull/8)：双栏只读客户端已合入。
- [PR #11](https://github.com/odango-chan/dsh-skill-studio/pull/11)：在其上完成原生右侧栏整改（CodeMirror Source + 官方 Document Preview + 官方文件导航），见 [客户端说明](packages/skill-studio/docs/DETAIL.md) 与 [证据](docs/evidence/README.md)。
- [Pages 工作流](.github/workflows/pages.yml) 构建当前正式 Bundle；[预览说明](tools/pages/README.md) 区分静态 Worker 与真正的 Hosted DSH。当前部署状态应以 GitHub Actions 为准，不能沿用旧 POC 的 PASS。
- [示例 Workspace](examples/README.md) 用于 UI 浏览器验收。
- Source 编辑保存、CA 模型驱动生成、Python LSP、Runtime、Hosted DSH 等仍未完成。

## 固定技术基线

- **DSH POC：** 0.2.2-rc.5，commit 9c2670d3bce5275e0d1610272958121af87787bb。当前 Pages workflow 与正式 Bundle 以此版本为准；升级必须重新验证插件生命周期、Workspace Remotes 和 Worker 预览。
- **CA Runtime Next：** 当前参考 main@c006e773e8105eb608685bee65b8e94b13cc0992。Runtime 已有可测试的 Python-native prototype；目前没有 CLI、Resolver、生产 Host/Provider 集成或 OS 级沙箱。
- **旧 Studio Demo：** odango-chan/ca-skill-studio-demo 只作为既有功能和实现经验的来源。新产品不复制其 CA-SL YAML Compiler、旧 Procedure Designer 或自建 AI Patch 工作流。

## 产品边界

- DSH 拥有 Agent、Session、Workspace、原生工具、权限审批、Chat、Agent Preset 和插件生命周期。
- Studio 拥有 Skill Explorer、源码工作区、Preview、语言服务集成、诊断展示、Package 导入导出和示例体验。
- CA 模式使用 DSH 原生 Agent Preset 与作者知识、任务提示词和语义工具，目标是从少量提示词生成规范 SKILL.md，并按需生成、验证和维护 Python Procedure；详细设计见 F04。
- 动态执行按本次请求生成临时 Python；确定性执行直接运行已验证的持久 Procedure；将临时实现固化为 Procedure 是独立的用户确认操作。
- Source 是唯一可编辑真源；Preview 是只读派生视图。
- DSH Web / Cordis Client 当前使用左 Source、右官方 Document Preview 两个原生 Dock Pane；这是该宿主的布局，不推广为所有客户端的固定规则。
- VS Code Desktop Extension 采用源码优先、按需预览：默认 Text Editor，右上角按需打开预览，布局交给 VS Code；不强制双栏、不增加第三栏。真实 DSH Chat 使用 VS Code Secondary Side Bar。
- 不建设第二套 Agent Loop、文件系统、Diff Patch、Compiler、Runtime 或 Procedure 图形编辑器。

## 在线部署

GitHub Pages 仅用于静态 DSH Web Worker 预览和文档。完整在线产品需要 Hosted DSH Web、受控反向代理、服务器侧 Workspace 持久化、凭据隔离、备份、重启恢复和升级/回滚验收。当前尚未部署完整 Hosted DSH Web。

## 当前设计入口

- [既有能力盘点](docs/design/00-existing-capability-inventory.md)：旧 Demo 功能、当前 POC、证据和逐项处置。
- [产品与功能重组](docs/design/01-product-functional-reorganization.md)：产品边界、分宿主交互、CA Mode 和阶段计划。
- [F00 DSH Platform Integration](docs/FD/F00%20DSH%20Platform%20Integration.md)：含 VS Code DSH Chat 外壳与可见性边界。
- [F03 Preview & Inspector](docs/FD/F03%20Preview%20%26%20Inspector.md)：区分 DSH Web 官方 Document Preview 与 VS Code 按需预览。
- 下一轮 VS Code UI/UX 任务：[Issue #15 预览交互](https://github.com/odango-chan/dsh-skill-studio/issues/15) · [Issue #16 DSH Chat 布局](https://github.com/odango-chan/dsh-skill-studio/issues/16)。
- [功能树与需求追踪](docs/治理/功能树与需求追踪基线.md)
- [IR / FD / SR 追踪](docs/IR/IR%20总登记册.md) · [FD 总索引](docs/FD/FD%20总索引.md) · [SR 总索引](docs/SR/SR%20总索引.md)
- [IR / SR 总索引](docs/SR/SR%20总索引.md)
- [在线部署蓝图](deploy/README.md)
