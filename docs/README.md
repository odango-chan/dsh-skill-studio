# SKILL Studio 文档地图

**当前基线：** 2026-12-03 · main @ f39f2b749abb28eeb6fb70ff905efec720f8e1ca

## 当前产品与实现

1. [根 README](../README.md) — 产品定位、当前 POC、固定版本和部署边界。
2. [既有能力盘点](design/00-existing-capability-inventory.md) — 对 ca-skill-studio-demo 历史实现和 DSH Next 当前 POC 的逐项审计。
3. [产品与功能重组方案](design/01-product-functional-reorganization.md) — 功能域、职责边界、双栏布局、CA Mode 工作流和路线图。
4. [总体架构](architecture/总体架构.md) — DSH / Studio / CA Mode / Runtime 的技术边界。
5. [DSH Web POC](architecture/DSH-Web-POC.md) — PR #4 / #5 的实现、测试和未完成验收。
6. [在线部署与持久化](architecture/在线部署与持久化.md) 与 [部署蓝图](../deploy/README.md) — Pages 静态预览和 Hosted DSH Web 的边界。

## 功能级详细设计（FD）

CA 模式的功能详细设计见 [F04 CA Mode Authoring System](FD/F04%20CA%20Mode%20Authoring%20System.md)，包括需求理解、SKILL.md 生成、Python Procedure、公共知识、Prompt Library、CA 工具、验证修复和语言格式选择。FD 位于 IR 与 SR 之间；本轮新增 IR-008、SR-009 和 SR-010。

## 需求与治理

- [功能树与需求追踪基线](治理/功能树与需求追踪基线.md)
- [IR 总登记册](IR/IR%20总登记册.md)
- [FD 总索引](FD/FD%20总索引.md)
- [SR 总索引](SR/SR%20总索引.md)
- [SR 管理规范](治理/SR管理规范.md)
- [修订记录](治理/修订记录.md)

## SR 设计

| SR | 主题 | 当前实现边界 |
|---|---|---|
| SR-001 | DSH 插件宿主集成 | Host / Client / Bundle 与原生安装卸载 POC 已验证；完整 SR 验收仍待完成 |
| SR-002 | Python Skill Workspace 与源码编辑 | Workspace Skill 发现/只读浏览已验证；编辑、保存、冲突保护未完成 |
| SR-003 | Python 语言服务与诊断 | 设计阶段；没有 Editor Python LSP 验收 |
| SR-004 | Procedure 执行轨迹可视化 | 设计阶段；依赖真实 Runtime Trace |
| SR-005 | DSH Agent 辅助编写 | CA Preset 已注册；真实模型驱动的多文件修改闭环未验收 |
| SR-006 | 诊断、测试与 Runtime 集成 | 设计阶段；Runtime CLI / 生产 Host 集成未就绪 |
| SR-007 | 在线部署与 Workspace 持久化 | Pages 静态 Worker 预览已部署；Hosted DSH Web 未部署 |
| SR-008 | Package 导入导出与示例 | 设计阶段；新仓尚未实现导入导出 |
| SR-009 | CA 模式 Skill 作者引擎 | 设计阶段；少量提示词生成 SKILL.md / Python 尚未验收 |
| SR-010 | CA 作者知识、提示词与工具体系 | 设计阶段；知识检索、Prompt Library 和语义工具尚未验收 |

## 当前证据口径

- 新仓 main：f39f2b749abb28eeb6fb70ff905efec720f8e1ca。
- DSH POC：0.2.2-rc.5 / 9c2670d3bce5275e0d1610272958121af87787bb。
- PR #5 exact PR Head workflow：[ #47063200785](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47063200785)。
- main Pages deployment workflow：[ #47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788)。
- Issue [#3](https://github.com/odango-chan/dsh-skill-studio/issues/3) 仍 OPEN。POC PASS 只证明对应测试范围，不自动关闭 SR 的全部 AC。

## 历史材料

旧仓 ca-skill-studio-demo 的 Theia、CA-SL YAML、Compiler、D1–D4 Designer 和 AI Authoring 文档保留为历史实现证据。它们不自动成为新产品的实现契约。重组结论以 [既有能力盘点](design/00-existing-capability-inventory.md) 和 [产品与功能重组方案](design/01-product-functional-reorganization.md) 为准。
