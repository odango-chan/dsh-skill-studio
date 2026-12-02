# SR 管理规范

> 版本：0.1.1 · 状态：DRAFT · 日期：2026-12-02

## 1. 追踪链

本仓采用：

**Feature → IR → SR → GitHub Issue → PR → Commit → Test / Evidence → SR 状态回填。**

- Feature 定位长期能力。
- IR 记录需求意图和预期结果。
- SR 定义独立实施范围、非目标、依赖和验收条件。
- Issue 是可执行任务和审计记录，不复制整份 SR。
- PR/Commit/测试/部署证据必须回链对应 SR。

## 2. 编号与状态

IR 和 SR 使用独立编号空间，编号永久保留，不复用。

SR 状态：
- DRAFT：范围/设计/依赖/验收尚未审定，不可作为正式实施授权。
- READY：设计、范围、责任、依赖和 AC 完整，可进入对应阶段门禁。
- IN_PROGRESS：实施已开始。
- IMPLEMENTED：实现已集成，验收可能仍未完成。
- VERIFIED：所有必需 AC 均有真实证据并通过。
- BLOCKED：当前范围因明确阻塞无法继续。
- SUPERSEDED / CANCELLED：终态。

IMPLEMENTED 不等于 VERIFIED；PR 合并不自动证明产品验收通过。

## 3. SR 最小结构

每份 SR 必须记录：上游 IR、SR ID、标题、版本、状态、日期；设计依据（文档/章节）；目标、范围、非目标；设计/实施依赖及阻塞范围；可验证 Acceptance Criteria；Issue、PR、Commit、测试命令、环境和结果；修订记录与替代关系。

一个 SR 可对应多个 Issue/PR/Commit；一个 PR 可实现多个紧密相关 SR，但必须逐项报告 AC。

## 4. 正式路径与快速通道

### 正式路径
以下变更必须有 SR：
- Python Skill 公开作者 API、Runtime 语义、Outcome/Evidence/Receipt/Trace schema；
- DSH Plugin Host/Client 契约或公开工具接口；
- Skill Package 结构、导入/导出、持久化格式；
- Workspace 文件写入、版本冲突与源码完整性保证；
- 权限、安全、在线部署、Workspace 隔离、凭据处理；
- 与 ca-runtime-next / DSH 的跨仓契约变化。

### 快速通道
低风险 UI/UX、文案、布局、颜色、图标、非语义展示改动：
- 可用单 PR 追踪，Issue 可选；
- 不强制逐项新建 IR/SR；
- 仍需相关测试和目标仓 CI；
- 不触及契约、持久化、安全和源码完整性边界。

快速通道只减轻流程，不放松正确性与安全要求。

## 5. 设计评审与实施

- 新 SR 初始为 DRAFT。
- 设计评审通过后才可转 READY。
- 正式实施前创建或引用覆盖范围的 GitHub Issue。
- 目标仓 PR 必须关联 Issue；Commit 通过 PR 可追溯。
- 合并和发布需遵循仓库保护规则及用户授权。
- 不得从未 READY 的 SR 自行推导实施范围。

## 6. 证据与状态

每项 AC 记录 AC ID、被测 SHA、测试命令/环境、实际结果与退出码、可访问证据位置、证据限制与未运行项。

禁止：
- 将设计完成写成实现完成；
- 将 mock/fixture 结果冒充真实 Runtime/Provider；
- 将 LSP 无错误或 pytest PASS 冒充业务 SUCCEEDED；
- 将 UNKNOWN 改写为 PASS；
- 将未部署的 Pages/DSH Web 写成已上线。

## 7. 文档修订记录

每份正式设计、规范、IR、SR 和治理文档都保留修订记录，包含日期、版本、修订者/模型、章节、修改、原因和关联。历史未知信息不得臆造。

## 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立轻量 SR 治理规范 | 参考 ca-agent-next 并适配 Studio 快速迭代 | Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | 正式路径 | 移除未采用的自建变更流程术语 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
