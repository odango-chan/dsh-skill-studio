# SR-008 — Skill Package / Dependency 导入、导出与示例

> 状态：DRAFT · 修订日期：2026-12-09
> 功能设计：[F07 Skill Package & Dependency Lifecycle](../FD/F07%20Package%20Lifecycle.md)
> 总体设计：[Package Explorer 与 Skill Python Extension 拆分](../architecture/package-explorer-extension.md)

## 目标与扩展归属

本 SR 定义 Package / Dependency 的导入导出能力及其与只读 Package Explorer 的协作。

- **Package Explorer**：独立、只读的基础 VS Code Extension。提供 Activity Bar 入口、Skills / Dependencies 视图、资源导航和公共 API。它不执行任何导入、写入、生成、Lock 修改或 Dependency 生命周期操作。
- **Skill Python**：独立功能 VS Code Extension，依赖 Package Explorer。首期承载 Python 相关 Importer、Schema 导入、Dependency Service 实现、Python 消费资源生成、Python Preview 和 Procedure 生成。
- **SKILL Studio Pack**：Extension Pack，仅组合安装 Package Explorer 与 Skill Python。

Package Explorer 单独安装时只有只读能力。Skill Python 安装后通过 Package Explorer API 注册补充只读资源 Provider，并使用 VS Code 原生 Commands / Menus contribution points 将自己的业务操作加入 Package Explorer 标题菜单和 Skill 右键菜单。Package Explorer 自己读取语言无关的 Dependency declarations / Lock / Snapshots。

## Skill Package 形态

- 安装后的 Skill Package 是 Workspace 中的目录；ZIP 只是导入/导出的传输格式。
- Demo 使用显式配置的 Skill root，不假设 DSH 专用的 `.agents/skills` 路径，也不递归扫描整个 Workspace。
- 根目录必须有 `SKILL.md`；frontmatter 的 `name` / `description` 必填，name 与目录名一致。
- 建议的 Procedure 入口为 `scripts/procedure.py`。该路径有 ca-runtime-next PR #9 的历史目录证据，但 PR #9 使用旧作者 API 且已关闭未合并；新路径仍需 ca-runtime-next / 中央 Skill Package 契约正式接受。
- 新版作者语法以 ca-runtime-next PR #16 的 Draft 候选为准；PR #15 是不同的运行时实现原型。不得混用 `@node(entry=True)` / `bind=` 原型语法与 PR #16 AST 赋值捕获语法。
- 不要求新包包含 `scripts/contract.py`、`scripts/when.py` 或 `procedure.pyi`；当前 v0.1 设计未规定这些文件。

建议的 Demo 目录：

    <configured-skill-root>/
    └── <skill-name>/
        ├── SKILL.md
        ├── schemas/             # 仅 Skill 自有 Schema
        ├── references/
        ├── scripts/
        │   └── procedure.py
        └── tests/

## Package Explorer 只读边界

- Package Explorer 有独立 Activity Bar View Container；VS Code 原生 Files Explorer 保留。
- 两者展示同一 Workspace 的真实文件，不维护镜像。
- Package Explorer 只读展示 Skills、Dependencies 和注册的资源。
- 文件通过中央原生编辑器打开后仍可正常编辑保存；但 Package Explorer 本身不写文件。
- 不提供 New / Import / Update / Remove / Generate / Validate / Build 等业务操作。
- 不提供任意文件/目录新增、删除、重命名、移动。
- Package Explorer 提供版本化 API：当前 Skill 上下文、只读 Dependency 读取、补充 ResourceProvider 注册和资源导航。
- Feature Extension 自己贡献命令及标题/右键菜单，不修改 Package Explorer 核心。

## Dependency 声明、Lock 与 Snapshot

沿用旧 Skill Studio 已建立的 Dependency 模型，不另造第二套 Package Manager：

- Workspace/project configuration 保存 Dependency declarations 与 authoritative Lock。
- 不可变、Digest 校验的 Dependency Snapshots 位于既有 `.skill-studio/dependencies/` 存储区域。
- 可重建的 Extension Cache 与不可变 Snapshot 分离。
- Dependency 通过精确身份、版本/Revision、来源和内容摘要绑定到 Snapshot。
- 缺失、摘要不匹配或损坏的锁定 Snapshot 必须报错，不能静默替换为远端最新版本。
- Refresh 只刷新/重新验证当前锁定版本，不自动更新 Lock。
- 更新依赖版本必须由用户明确执行 Update Lock。
- Remove 通过 Dependency Service 更新声明和 Lock；仅当 Snapshot 不再被引用时才允许回收。禁止用户通过文件树直接删除 Snapshot。
- Compiler / Runtime 消费精确 Snapshot 输入，不负责下载、安装、更新或管理 Lock。

本 SR 不新造 Lock 文件名、Manifest schema 或 Snapshot 布局。正式实施前必须从旧 Skill Studio 源码与测试恢复精确契约。已退役的 CA-SL `skillc.lock/v0.1` 不自动转换成新的可信 Snapshot。

## Importer 与 Dependency Service

### 职责分离

| 职责 | Importer | Dependency Service |
|---|---|---|
| 识别业务资源格式 | 是 | 否 |
| 解析 OpenAPI / JSON Schema | 是 | 否 |
| 解析本地 `$ref` 闭包 | 是 | 否 |
| 生成 Python 消费资源 | 是 | 否 |
| 选择包身份/版本并提供来源信息 | 提供候选 | 校验和记录 |
| 创建不可变 Snapshot | 提供完整内容 | 负责 |
| Digest / Integrity | 提供期望摘要/内容 | 负责验证 |
| 声明与 Lock | 否 | 负责 |
| Refresh / Update Lock / Remove | 否 | 负责 |

Importer 是业务相关插件点，首期由 Skill Python 实现。Dependency Service 的契约保持语言无关，首期实现也由 Skill Python 承载；Package Explorer 直接读取声明、Lock 和 Snapshot 的公共契约并只读展示结果，不依赖 Skill Python 提供 DependencyProvider。

### UI 入口

Skill Python 在以下两个位置贡献自己的命令：

1. Package Explorer 标题菜单：**Add Dependency from Library**。
2. Skill Package 右键菜单：**Add Dependency from Library**，自动使用当前选中的 Skill。

两者进入同一个 Skill Python Importer + Dependency Service 流程。Package Explorer 单独安装时不出现这些导入命令。

## Schema / OpenAPI Dependency 导入

Demo 支持：
- OpenAPI 3.x YAML/JSON；
- JSON Schema YAML/JSON；
- Importer 能安全解析的相对/本地 `$ref` 闭包。

导入流程：
1. 从 Library 选择资源；查看类型、发布者/来源、精确版本/Revision、内容摘要和文件清单。
2. 解析包身份和 Schema 引用闭包；首版不联网获取远程引用。
3. 预览完整 Snapshot 内容、依赖声明、目标身份和冲突。
4. 校验所有路径、Schema 引用、包元数据和 Digest。
5. 通过 Dependency Service 原子创建不可变 Snapshot 并更新项目声明/Lock。
6. Package Explorer 收到 Provider 更新后刷新只读 Dependencies 视图。

失败时不得留下半个 Snapshot 或部分更新的 Lock。

**导入目标是 Dependency Snapshot，不是 Skill 的 `schemas/`。** `schemas/` 仅放置 Skill 自己拥有和维护的 Schema。导入的外部 Schema 与其来源、版本、Digest 和引用闭包一起保留在 Dependency Snapshot 中。

Schema-only Dependency 只提供 Schema。OpenAPI operation 不自动等于 Capability / Callable，也不隐含 Owner 信任、Runtime Grant 或执行权限。

## Dependency 中的 Python 消费资源

Importer 可以根据锁定 Schema 生成 Python 消费资源：

    .skill-studio/dependencies/<dependency-alias>/<snapshot-id>/
    ├── source/                 # 原始 Schema / OpenAPI 与引用闭包
    └── generated/
        └── python/             # 由对应 Importer 生成的 Python 资源

此树是对既有 Snapshot 区域的逻辑说明，不是对新路径/manifest 的重新定义；实施时以恢复出的旧 Dependency contract 为准。

- 原始 source 与 generated/python 都属于不可变 Snapshot。
- 生成资源绑定 source digest 与 generator version。
- 重新生成不得原地修改已发布 Snapshot；必须形成新的内容版本/生成结果并通过 Lock 明确选用。
- 生成的 Python 消费资源只反映 Schema 能够证明的类型/结构；不得臆造 Capability/Callable 或业务执行行为。
- 文件名和输出集合由 Importer 决定；不强制 `.pyi` 或某个通用文件清单。

## Python Preview 与 Procedure 生成

这两项由 Skill Python 提供，不属于 Package Explorer。

### Preview as Python

- 根据 Skill、锁定 Dependencies 和权威目录生成只读虚拟 Python 文档。
- 使用 VS Code 虚拟文档 API，并赋予 Python Language Mode，复用原生语法高亮。
- Preview 不写入 Skill Package 或 Dependency Snapshot。
- 明确标识为 Preview，不是可执行源码，也不是持久 Procedure。

### Generate Procedure

- Demo 的固定路径候选：`scripts/procedure.py`。
- 输入必须区分 Schema、权威 Capability/Callable/Predicate Catalog、SKILL.md / References。
- Schema 不能独立推导业务流程或 Capability 身份；未知绑定保留 TODO。
- 语法以 ca-runtime-next PR #16 Draft 候选为准，不能混用 PR #15 原型语法。
- 写入真实 Procedure 前必须预览目标和冲突；已存在文件必须显式确认覆盖。
- 生成代码不自动执行。

## ZIP 导入导出与模板

首期由 Skill Python 作为 Feature Extension 提供 package-level 操作；Package Explorer 只显示变更结果。

- ZIP 是目录 Skill Package 的传输格式，不是 Runtime 执行格式。
- 导入前确认唯一、无歧义的 Package 根。
- 拒绝路径穿越、绝对路径、越界 symlink、重复规范化路径、特殊文件、超限资源和不安全压缩比。
- 目标必须位于显式配置的 Skill root 下。
- 先 staging、校验、预览冲突，再原子提交；失败时原包不变。
- 导入不执行 Python、不运行 tests、不安装第三方依赖。
- 新 Skill 模板创建也由 Skill Python 的 package authoring command 执行，不属于 Package Explorer。

## 验收条件

- Package Explorer 单独安装时，Skills / Dependencies 可只读浏览；不存在导入、写入、更新、删除或生成命令。
- Skill Python 安装后自动依赖 Package Explorer，并通过 API 注册补充只读 ResourceProvider。
- Skill Python 自己贡献 Add Dependency from Library 到标题菜单和 Skill 右键菜单。
- 导入创建完整不可变 Snapshot，保存原始 Schema、引用闭包、来源、精确版本和 Digest。
- Refresh 不修改 Lock；Update Lock 必须显式操作。
- 缺失、损坏或 Digest 不匹配的锁定 Snapshot fail closed。
- Schema 和生成 Python 消费资源不复制到 Skill 自有 `schemas/` 或 `scripts/`。
- Python Preview 是只读虚拟文档；Procedure 生成要求显式确认写入。
- 所有扩展源码和测试使用 TypeScript；不依赖 DSH。

