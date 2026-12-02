# SR-006：诊断、测试与 Runtime 集成

> 版本：0.1.0 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-005 · 设计依据：总体架构 §4、§6  
> 目标仓：odango-chan/dsh-skill-studio

## 目标
用标准 Python 工具链和真实 Runtime 验证替代自建 Compiler；分层展示诊断、测试和执行结果。

## 范围
- 接入 Python syntax/type/lint 工具和 LSP 诊断。
- 用户明确触发后运行 Skill 自带的 pytest tests。
- Runtime 可用后，通过其 CLI/API 执行 `dispatch` / `run` 并读取结构化结果。
- 区分编辑诊断、pytest 结果、Runtime Outcome、Owner/Provider Evidence。
- 保留命令、环境、版本、退出码和原始输出的证据引用。

## 非目标
不实现自有 Compiler、AST 检查器或自定义 Test DSL；不将 pytest PASS 视为 CA Run SUCCEEDED；不在 ca-runtime-next CLI 尚未实现时伪造 Runtime 结果；不在浏览器直接执行 Python。

## 验收条件
- AC-006-01：Python 静态诊断与 pytest 结果在 UI 中明确区分来源。
- AC-006-02：pytest 运行有明确用户触发、工作目录、命令、退出码和输出。
- AC-006-03：Runtime 未安装/不可用时显示 NOT_AVAILABLE，不提供假运行成功态。
- AC-006-04：Runtime 可用后，Studio 能显示结构化 Run Outcome、Verdict、Evidence/Receipt 引用。
- AC-006-05：Operation 成功但 Postcondition 未 PASS 时，UI 不显示业务成功。
- AC-006-06：UNKNOWN/UNRESOLVED 保持原语义，不降级成 PASS/普通失败。

## 依赖
Python toolchain / pytest；ca-runtime-next 实际 Runtime/CLI/API 实现与 Trace/Output contract；DSH Host 受控命令执行与权限审批。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立不含自建 Compiler 的验证需求 | Python-native 作者模型改用标准工具链 | IR-005；Issue #1 |
