# DSH Skill Studio

**面向 Python-native CA Skill 的 DeepSeek Harness 插件与在线开发工作台。**

本仓是新一代 Skill Studio 的产品与实现仓。目标是复用 DeepSeek Harness 的 Agent、Session、Tool、Workspace 和插件生命周期，让 Agent 参与 Skill 理解、生成、修改、测试与迭代；同时提供专业的 Source-first 编辑、只读 Procedure 执行轨迹可视化。Agent 修改、权限审批和改动反馈使用 DSH 原生会话。

## 当前定位

- 宿主：DeepSeek Harness（DSH）。
- 作者模型：以 [ca-runtime-next](https://github.com/odango-chan/ca-runtime-next) 的 Python-native Skill authoring convention 为目标设计。
- 编辑环境：DSH 原生插件 UI + Source-first Editor + Preview/Inspector。
- 只读流程可视化：基于真实 Runtime execution trace，支持从节点导航到 Python 源码。
- 验证：Python Language Server、标准诊断、pytest 和真实 Runtime；不自建 Skill Compiler。
- 在线版：通过受控主机上的 DSH Web 提供完整 Agent 工作台，并使用持久化 Workspace。GitHub Pages 只适合文档/静态展示。

## 当前状态

- 仓库已创建为 Public。
- 设计治理 Issue：[#1](https://github.com/odango-chan/dsh-skill-studio/issues/1)。
- 初始设计基线 PR：[#2](https://github.com/odango-chan/dsh-skill-studio/pull/2)，OPEN / Draft。
- 已建立 F01-F08、IR-001..007、SR-001..008 初稿；全部 SR 仍为 DRAFT。
- 插件代码、在线服务、Runtime 集成均尚未实现；不得将设计稿或文档检查描述为产品 PASS。

## 导航

- [AGENTS.md](AGENTS.md)
- [功能树与需求追踪基线](docs/治理/功能树与需求追踪基线.md)
- [IR 总登记册](docs/IR/IR%20总登记册.md)
- [SR 总索引](docs/SR/SR%20总索引.md)
- [总体架构](docs/architecture/总体架构.md)
- [旧 Studio 功能迁移盘点](docs/architecture/旧Studio功能迁移盘点.md)
- [Procedure 执行轨迹可视化](docs/architecture/Procedure可视化.md)
- [在线部署与持久化](docs/architecture/在线部署与持久化.md)
- [治理规则](docs/治理/SR管理规范.md)

- [首个 DSH Web POC 验证方案](docs/architecture/DSH-Web-POC.md)

## 上游设计基线

| 来源 | 固定基线 | 用途 |
|---|---|---|
| [ca-runtime-next](https://github.com/odango-chan/ca-runtime-next) | `623d52f3ac84133fdd4e3e53bb55efb9b2fb7c70` | Python-native Skill authoring / Runtime 目标设计；不代表 Runtime 已实现 |
| [ca-agent-next](https://github.com/odango-chan/ca-agent-next) | `e8c8dcbe0c5df2e8f3b3f24bf545e8a84c9cf79f` | IR/SR、功能树、修订记录、Issue/PR/证据追踪治理参考 |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | `841f76d3c51966375ebed9b25512ebce4ac02079` | DSH 0.2.3-alpha.3 插件 API 研究基线；Developer Preview |
| [ca-skill-studio-demo](https://github.com/odango-chan/ca-skill-studio-demo) | `9505e9f9bc4359be4438f2c5c39c49f93f9f785a` | 旧 Studio 功能、UI 和测试证据的只读迁移来源 |

## License

尚未选择 License；在确认授权范围前不对代码授予额外许可。
