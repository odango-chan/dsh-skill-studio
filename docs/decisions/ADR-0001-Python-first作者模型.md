# ADR-0001：采用 Python-first Skill Authoring

> 状态：PROPOSED · 日期：2026-12-02  
> 关联：IR-002、IR-005；SR-002、SR-003、SR-006

## 背景
旧 Studio 的主要编辑模型围绕 YAML/静态 Procedure 和 Compiler。新一代 Python-native Skill 以 SKILL.md 和按需使用的 Python 脚本为作者入口，使用普通 Python 函数和控制流；when、contract、procedure 的文件布局与契约以中央接受的 Skill / Runtime 规范为准，不由 Studio 强制创建所有入口文件。

## 决策
1. Studio 以 Python-native Skill Package 为首要编辑目标。
2. SKILL.md 是 Agent-facing 入口；Python scripts 是 CA 专用入口。
3. Procedure / Node / Check 的语法由 ca-runtime-next 和中央 CA Skill 规范定义；当前 ca-runtime-next README / ADR 与随包 ca-skill-author 对 `@check` 的要求存在差异，统一前不在 Studio 内冻结装饰器集合。
4. 保留 Precondition / Operation / Observation / Postcondition 四阶段语义。
5. 不建设自定义 Compiler、Python AST frontend、静态 Graph IR 或 LangGraph。
6. 采用 Python LSP、标准 lint/type 工具、pytest 和真实 Runtime 结果。
7. 不建立 CA-SL 1.6.0 YAML 兼容层；两种作者模型明确区分。

## 后果
- Studio 变轻：无需维护 YAML Compiler/WASM Worker。
- Python 编辑体验变重要：LSP、诊断和跳转构成源码编辑体验。Agent 修改复用 DSH 原生文件工具、权限流程和改动反馈。
- Procedure 视图改为只读 Execution Explorer，使用实际 Trace 并支持跳转源码。
- Python trusted-code 风险必须在 Host 和在线部署边界显式处理。
- 当前 ca-runtime-next main `c006e773e8105eb608685bee65b8e94b13cc0992` 已有可测试的 Python Runtime prototype，但尚无 CLI、Resolver、生产 Host/Provider 集成或 OS 级沙箱；Studio 只能展示实际可获得的 Runtime 结果，不得将 prototype 单测或静态诊断伪装成生产 Runtime 能力。

## 重新评估条件
若后续真实需求要求静态覆盖所有分支、静态权限证明或可发布静态执行计划，应重新讨论作者模型，不得暗中增加 AST/Compiler。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 提出 Python-first ADR | 新仓产品方向 | Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | 后果 | 对齐 DSH 原生编辑与只读执行视图 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
| 2026-12-03 | 0.1.2 | GPT-6.2 | 决策、后果 | 暂缓冻结装饰器和强制文件布局，更新 Runtime prototype 状态 | 对齐当前用户决策并记录上游 `@check` 语义差异 | ca-runtime-next main c006e773；ca-skill-author POC |
