# ADR-0002：Procedure 视图采用 Runtime Trace，而非静态 DAG

> 状态：PROPOSED · 日期：2026-12-02  
> 关联：IR-003；SR-004

## 背景
普通 Python 控制流可包含条件、循环、异常和函数调用。没有 Compiler/AST frontend/Graph IR 时，Studio 无法可靠推导完整静态执行图。

## 决策
- Procedure View 以 Runtime 实际产生的 Trace 为权威输入。
- 无 Trace 时只显示源码结构/入口列表，不生成推测连线。
- Trace 只代表实际观察到的路径；多次 Trace 可以对比，但不能宣称完整分支覆盖。
- 首期画布只读，源码仍是唯一编辑真源。
- Trace schema 未由 Runtime 固定前，只允许 mock UI prototype，不能计入集成验收。

## 后果
- 需要 Runtime 提供稳定 Node invocation、Stage、Check、Operation、Observation、Outcome 与 source locator。
- 旧 YAML Procedure Designer 不能直接迁移为新语义。
- 用户可通过测试用例触发多条真实路径，再在 Studio 比较 Trace。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 提出 Trace-first 可视化 ADR | Python 动态控制流不能静态无损还原 | Issue #1 |
