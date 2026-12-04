# SKILL Studio on DeepSeek Harness

**SKILL Studio 是运行在 DSH 上的 Skill 创建、浏览、编辑、维护和验证工作台。CA 模式是 DSH 原生 Agent Preset，不是第二个 Studio 产品或独立 Agent Runtime。**

- [既有能力盘点](docs/design/00-existing-capability-inventory.md)
- [产品与功能重组方案](docs/design/01-product-functional-reorganization.md)
- [功能级详细设计（FD）总索引](docs/FD/FD%20总索引.md)
- [总体架构](docs/architecture/总体架构.md)
- [SR 总索引](docs/SR/SR%20总索引.md)
- [当前 POC 与验收边界](docs/architecture/DSH-Web-POC.md)

## 首版 TypeScript 客户端（只读）

正式产品从 `packages/skill-studio` 的 TypeScript 入口开始构建；`poc/` 与旧
`ca-skill-studio-demo` 不作为产品代码来源，仅作为行为与样例参考。

- 左导航 **SKILL Studio** → 当前 Session 的 Workspace；主区固定左 Source、右
  Preview，两栏来自同一次读取与同一版本。
- 复用 DSH 原生 `sidebar.panellist` / `main` / `sidebar.files.tree` /
  `workspaceFiles.list|read`、主题 token 与生命周期；不修改 Harness Core。
- 当前 Markdown 仍使用插件内的临时安全渲染器（不注入 HTML、拒绝不安全协议），
  相对链接以当前目录为基址并做 Workspace 边界校验。**待整改：**固定 DSH
  版本已具备原生右 Sidebar 的 Markdown / Code 文件预览；当前独立 main 面板
  尚未接入该 Session-scoped 预览，Source 也暂无语法高亮。
  详见 [客户端说明](packages/skill-studio/docs/DETAIL.md) 和 PR #8 复评。
- 本版只读：保存、Schema 导入、Python LSP、模型生成、Runtime 与 Procedure
  晋级不在范围内。

构建、安装与验收：

```sh
pnpm install
pnpm typecheck && pnpm test && pnpm build
# DSH → Plugins → Add plugin → 选择 packages/skill-studio 绝对路径
```

实机证据：[docs/evidence](docs/evidence/README.md)。

## 当前实现状态（2026-12-04）

**单一产品源码**：`packages/skill-studio/`。Host、TypeScript Client、CA Mode Agent Preset 和 `ca-skill-author` 已集中在这个 Bundle，构建产物统一为 `lib/`。旧 POC 实现已从工作树清理，历史仍可通过 Git 查询。

- [PR #7](https://github.com/odango-chan/dsh-skill-studio/pull/7)：功能设计已合入。
- [PR #8](https://github.com/odango-chan/dsh-skill-studio/pull/8)：双栏只读客户端已合入，但原生 Sidebar/Markdown、高亮仍待整改。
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
