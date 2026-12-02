# SR-004：Procedure 执行轨迹可视化

> 版本：0.1.0 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-003 · 设计依据：Procedure可视化设计 §1-§6；ADR-0002  
> 目标仓：odango-chan/dsh-skill-studio

## 目标
重做旧 YAML DAG 流程图，改为展示 Python-native Procedure 的真实执行轨迹；视图明确区分源码声明、实际执行和未覆盖路径。

## 范围
- 从 Runtime trace 读取 Procedure、Node invocation、Stage、Check Verdict、Operation、Observation 和 Outcome。
- 以 React Flow 或等价画布呈现实际 Node 调用顺序与已记录事件。
- 每个节点可跳转到对应 Python 源码位置。
- 支持查看单次 Run 和对比多次 Run。
- 无 Trace 时显示源码结构/空状态，不推测完整边。

## 非目标
不静态解析任意 Python 推导所有 if/loop/exception 分支；不实现 AST Parser、Compiler 或 Graph IR；不把一次运行路径宣称为完整 Procedure 图；首期不通过画布修改 Python 源码。

## 验收条件
- AC-004-01：无 Trace 时不绘制虚构连线，并提示尚无执行记录。
- AC-004-02：有 Trace 时仅绘制 Runtime 实际记录的 Node invocation 顺序/事件。
- AC-004-03：节点显示 Node ID/函数定位、阶段、Verdict/Outcome 和关联诊断。
- AC-004-04：点击节点或事件可定位到 Python 文件和行号。
- AC-004-05：多次 Trace 对比区分共同路径、不同观测路径和未覆盖部分，不声称完整静态覆盖。
- AC-004-06：Trace 数据缺字段或版本不匹配时显示不完整状态，不补造事件。

## 依赖
ca-runtime-next 必须实际提供稳定 Trace event contract；当前上游 main 仅为设计基线，Runtime/CLI 尚未实现。未有真实契约前只可开发独立 UI 原型，不可宣称集成 PASS。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 trace-first 可视化需求 | Python 控制流不能静态还原为完整 DAG | IR-003；Issue #1 |
