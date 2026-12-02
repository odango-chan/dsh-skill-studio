# Procedure 执行轨迹可视化设计

> 版本：0.1.0 · 状态：DRAFT · 日期：2026-12-02

## 1. 为什么必须重做

旧 Studio 的 Procedure 视图以 YAML 静态 DAG 为基础。Python-native 作者模型用普通函数和 Python 控制流定义实际执行路径；不建设 AST frontend、Compiler 或 Graph IR，就不能可靠推导完整静态分支。

因此，新 Studio 不再把静态 YAML 流程图平移到 Python。新视图以 Runtime 实际记录的 Execution Trace 为事实来源。

## 2. 三种信息必须区分

| 信息 | 来源 | 可展示内容 | 不得声称 |
|---|---|---|---|
| Source Outline | Python 源码/装饰器约定 | procedure、node、check 的文件与符号导航 | 不得称为完整控制流图 |
| Execution Trace | Runtime 结构化记录 | 实际发生的 Node invocation、阶段、Check、Operation、Observation、Outcome | 不得推断未执行分支 |
| Trace Comparison | 多次独立 Run 的 Trace | 已观察到的路径差异、共同步骤、结果差异 | 不得声称覆盖所有可能路径 |

## 3. 视图模型

建议以 React Flow 或等价画布呈现：
- Procedure：Run 的入口与身份。
- Node：由 `@node` 标记的真实函数调用实例；同一 Node 多次调用应显示不同 invocation index。
- Stage：Precondition、Operation、Observation、Postcondition。
- Check：`@check` 调用及 Verdict（PASS/FAIL/UNKNOWN）。
- Outcome：SUCCEEDED / FAILED / SAFE_STOPPED / UNRESOLVED 等 Runtime 终态。
- Operation / Observation：显示 Host 验证后的调用/事实摘要和引用，不复制 Owner 私有实现细节。

边只表示 Trace 明确记录的先后/调用关系。若 Runtime 没有输出足够事件，Studio 不补造边。

## 4. 首期行为

1. 无 Trace：显示 Source Outline 和“尚无执行记录”，不绘制推测连线。
2. 单次 Trace：显示实际 Node/Stage 时间线或路径。
3. 多次 Trace：允许按 Run 叠加或并排比较。
4. 源码跳转：节点/Check 事件可定位到文件、符号和行号（前提是 Trace 提供稳定 source locator）。
5. 不完整 Trace：明确显示缺失字段/版本不匹配，状态为 PARTIAL/UNAVAILABLE。
6. 未覆盖路径：显示“未观察到/未知”，不推断不存在。

## 5. 不做静态 Python 流程反编译

- 不扫描 AST 生成 Graph IR。
- 不通过 if/while/try/return 的静态分析声称完整覆盖。
- 不从函数定义顺序推断运行顺序。
- 不把 Node 声明列表当成所有可达路径。
- 不把 Check Verdict 本身当成整条 Procedure 的最终 Outcome。

若未来需要图形化编排和回写 Python，必须另行定义显式源代码生成规则、冲突检测和双向一致性；不属于首期 Trace View。

## 6. Runtime Trace 契约依赖

ca-runtime-next 当前主线为设计基线，未实现 Runtime/CLI。SR-004 的产品实施必须等待真实 Trace schema 或通过单独 Issue 固定最小 Trace event contract。可先做 UI mock，但必须标记 MOCK，不计入 Runtime 集成 PASS。

## 7. 验收

对应 [SR-004](../SR/SR-004-Procedure执行轨迹可视化.md) 的 AC-004-01～06。

## 8. 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 从静态 DAG Designer 改为 Trace View | Python 动态控制流不可无损静态还原 | IR-003；SR-004；Issue #1 |
