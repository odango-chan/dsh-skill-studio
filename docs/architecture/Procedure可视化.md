# Procedure 执行轨迹可视化设计

> 版本：0.1.3 · 状态：DRAFT · 日期：2026-12-03

## 1. 为什么必须重做

旧 Studio 的 Procedure 视图以 YAML 静态 DAG 为基础。Python-native 作者模型用普通函数和 Python 控制流定义实际执行路径；不建设 AST frontend、Compiler 或 Graph IR，就不能可靠推导完整静态分支。

因此，新 Studio 不再把静态 YAML 流程图平移到 Python。新视图以 Runtime 实际记录的执行数据为事实来源。第一版更准确的产品形态是 **Procedure Execution Explorer（执行探索器）**：Node 调用树 + 执行顺序 + Verdict/Outcome/Evidence 面板，而不是声称能展示完整静态流程图。

## 2. 三种信息必须区分

| 信息 | 来源 | 可展示内容 | 不得声称 |
|---|---|---|---|
| Source Outline | Python LSP Document Symbols / Workspace Symbols | procedure、node、check 的文件与符号导航 | 不得称为完整控制流图 |
| Execution Records | Runtime 结构化记录 | Node invocation 生命周期、Check Verdict、Run Outcome、Mutation Receipt、Evidence 引用 | 不得推断未记录的 Operation/Observation 细节 |
| Run Comparison | 多次独立 Run 的记录 | 已观察到的 Node 调用树、执行顺序和 Verdict/Outcome 差异 | 不得声称覆盖所有可能分支 |

## 3. 当前 ca-runtime-next 目标记录可支持的视图

按固定设计基线，Runtime 目标记录包含：

1. **Node lifecycle record**
   - `nodeId = (skillId, procedure qualified name, node qualified name)`
   - Invocation-wide 单调递增的 `index`
   - `parentIndex`（若有）
   - entry / exit status
   - Skill / code version

2. **Check Verdict record**
   - stage：PRECONDITION / POSTCONDITION
   - nodeId、qualified check
   - verdict：PASS / FAIL / UNKNOWN
   - observationEpoch
   - diagnosticCode

3. **Run result**
   - Outcome status / reason
   - mutations：commitState + receiptRef
   - evidenceRefs / receiptRefs

当前目标 CLI 结果没有单独定义完整的 `operations[]` 或 `observations[]` 事件数组。因此首期不得假设 Studio 能逐条显示所有 Operation 和 Observation 的输入、输出或事实内容。若未来 Runtime 增加版本化事件契约，再通过新 SR/ADR 扩展。

## 4. 视图模型

使用只读调用树或只读画布，配合事件及结果详情。

- Procedure：Run 入口和身份。
- Node invocation：每次真实 Node 调用一个实例；同一 Node 重复调用必须保留不同 index。
- Parent-child：仅当 Runtime 记录 `parentIndex` 时绘制父子边。
- Sibling order：按 Runtime 的 index 排序显示时间顺序，但不把相邻兄弟自动连成语义边。
- Check：显示真实 Verdict、Stage、qualified check、observationEpoch 和 diagnosticCode。
- Outcome：显示 SUCCEEDED / FAILED / SAFE_STOPPED / UNRESOLVED、reason。
- Mutation：显示 commitState 和 Receipt 引用。
- Evidence：显示 Evidence 引用及 Runtime/Host 提供的可读元数据。

**不允许**从 Python 的 if/while/try/return、函数定义顺序或源码缩进推断分支边、条件标签或完整流程。Node 的 parentIndex 只证明调用父子关系，不证明任意两个相邻 Node 之间存在直接语义转移。

## 5. 首期行为

1. 无 Run/Trace：显示 Source Outline 和“尚无执行记录”，不绘制推测连线。
2. 单次 Run：显示 Node 调用树、index 顺序、Check Verdict、Outcome、Mutation/Receipt 与 Evidence。
3. 多次 Run：允许并排比较调用树和已记录结果；未执行分支标记为“未观察到”，不是“不可达”。
4. 源码跳转：用 Node/Check qualified name 与 Python LSP 符号索引定位；无法可靠映射时显示符号名，不猜测行号。
5. 不完整记录：明确显示缺失字段/版本不匹配，状态为 PARTIAL/UNAVAILABLE。
6. Operation/Observation 详情：仅当 Runtime 明确输出相应版本化事件时展示；不得从源码推断。

## 6. 不做静态 Python 流程反编译

- 不扫描 AST 生成 Graph IR。
- 不通过 if/while/try/return 的静态分析声称完整覆盖。
- 不从函数定义顺序推断运行顺序。
- 不把 Node 声明列表当成所有可达路径。
- 不把 Check Verdict 本身当成整条 Procedure 的最终 Outcome。
- 执行图只读。节点和检查项支持查看、导航、比较。编辑操作进入 Python 源码。

## 7. Runtime Trace 契约依赖

ca-runtime-next 当前 main 已有可测试的 Python Runtime prototype，但尚无 CLI、Resolver、生产 Host/Provider 集成或已发布的稳定 Trace Schema。其架构文档给出了目标 Node record 形状，但 SR-004 产品实施仍必须等待 Runtime / Host 实际输出真实记录，并通过单独 Issue 固定版本化的 Trace contract。

可先做 UI mock，但必须标记 MOCK；不得将 Mock 数据计入 Runtime 集成 PASS。

## 8. 验收

对应 [SR-004](../SR/SR-004-Procedure执行轨迹可视化.md) 的 AC-004-01～08。

## 9. 修订记录

| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 从静态 DAG Designer 改为 Trace View | Python 动态控制流不可无损静态还原 | IR-003；SR-004；Issue #1 |
| 2026-12-02 | 0.1.1 | GPT-6.2（ChatGPT） | §2-§7 | 对齐 ca-runtime-next 当前 Node/Verdict/Outcome 目标字段；收敛为调用树与结果探索器 | 避免声称 Runtime 已提供未定义的 Operation/Observation 事件流 | IR-003；SR-004；PR #2 |
| 2026-12-02 | 0.1.2 | Codex | §4、§6、§8 | 确认执行图只读、交互仅用于查看和导航 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
| 2026-12-03 | 0.1.3 | GPT-6.2 | §7 | 更新 Runtime prototype 状态，保留稳定 Trace Schema 和生产集成缺口 | 不把 Runtime prototype 等同于可消费的生产 Trace | ca-runtime-next main c006e773 |
