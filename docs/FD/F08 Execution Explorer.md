# F08 Execution Explorer

> 版本：0.1.1 · 状态：DRAFT · 日期：2026-12-04

关联需求见 [SR-004](../SR/SR-004-Procedure%E6%89%A7%E8%A1%8C%E8%BD%A8%E8%BF%B9%E5%8F%AF%E8%A7%86%E5%8C%96.md)。

当前证据：缺少版本化的真实 Runtime 轨迹接入，产品验收为 NOT_RUN。

## F08.01 Runtime Node lifecycle 调用树

选取 Run 后按 index 和明确的 parentIndex 构造调用树，显示节点和进入/退出状态。无 Run 时仅提供源码概览。

## F08.02 Check Verdict / Run Outcome / Receipt / Evidence

逐条呈现实际记录的 Verdict、Run Outcome、提交状态及证据引用。缺字段、版本不匹配时标注 PARTIAL 或 UNAVAILABLE。

## F08.03 Run 对比与源码跳转

按 Run 与代码版本比较已观察到的调用和结果。跳转源码依赖可核实的 LSP 符号映射，无法定位时提示缺失。

## F08.04 只读；不推断未观测控制流

视图仅供查看与导航。没有观测到的分支标为未知；修改操作回到 Source 或原生 Agent 会话。

## 轨迹查看

在当前 Procedure 的 Inspector 选择 Run 与代码版本，按真实父子调用展开节点。选中节点后在同一 Inspector 内查看 Verdict、Receipt 和 Evidence；返回保留选中项。对比时标明两次 Run 的版本，只有能解析的位置才提供源码跳转。首次打开且无 Run 时显示「暂无执行记录」和可用源码概览。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。
