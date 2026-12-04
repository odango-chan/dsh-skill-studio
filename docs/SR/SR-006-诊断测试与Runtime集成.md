# SR-006：诊断、测试与 Runtime 集成

> 版本：0.1.4 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-005 · 设计依据：总体架构 §4、§6  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F06 Diagnostics & Testing](../FD/F06%20Diagnostics%20%26%20Testing.md)、[F04 CA Mode Authoring System](../FD/F04%20CA%20Mode%20Authoring%20System.md)。

## 目标
用标准 Python 工具链和真实 Runtime 验证替代自建 Compiler；分层展示诊断、测试和执行结果。

## 范围
- 消费 SR-003 提供的编辑器诊断；本 SR 负责 pytest、Runtime 调用与执行证据。
- 用户明确触发后运行 Skill 自带的 pytest tests。
- Runtime 可用后，通过其正式 CLI/API 执行 `dispatch` / `run` 并读取结构化结果。
- 为 SR-009 生成的 Procedure 和动态调用候选提供分层验证；每次动态执行需绑定本次代码快照和输入。
- 动态 Python 的临时执行入口、授权、隔离和证据契约必须由 Runtime / Host 正式支持；当前固定 Runtime prototype 缺少正式动态执行 API 和所需隔离，Studio 动态执行为 BLOCKED，接口为 NOT_AVAILABLE。
- 区分编辑诊断、pytest 结果、Runtime Outcome、Owner/Provider Evidence。
- 保留命令、环境、版本、退出码和原始输出的证据引用。

## 执行授权

由授权用户在 Web UI 显式触发，Host 校验当前 Workspace、Workspace root 内的包路径和输入版本。首次执行或受信输入有变化（包括导入、来源或实际将要运行的源码、测试及项目配置变动）需用户再次确认当前执行快照；导入不会授予执行信任。测试与 Runtime 调用使用 Host 固定工具入口和参数清单、明确的包内工作目录及受限环境，拒绝自由 shell 字符串。任务执行与 Studio Agent 的工具范围独立。DSH 文件写入审批不授予 Python 执行权限或 Procedure 晋级授权。取消和超时应终止进程树、收集退出状态，并保留已发生的副作用和结果未知信息。

## 非目标
不实现自有 Compiler、AST 检查器或自定义 Test DSL；不将 pytest PASS 视为 CA Run SUCCEEDED；不在 ca-runtime-next CLI 尚未实现时伪造 Runtime 结果；不在浏览器直接执行 Python。

## 验收条件
- AC-006-01：Python 静态诊断与 pytest 结果在 UI 中明确区分来源。
- AC-006-02：pytest 运行有明确用户触发、工作目录、命令、退出码和输出。
- AC-006-03：Runtime 未安装/不可用时显示 NOT_AVAILABLE，不提供假运行成功态。
- AC-006-04：Runtime 可用后，Studio 能显示结构化 Run Outcome、Verdict、Evidence/Receipt 引用。
- AC-006-05：Operation 成功但 Postcondition 未 PASS 时，UI 不显示业务成功。
- AC-006-06：UNKNOWN/UNRESOLVED 保持原语义，不降级成 PASS/普通失败。

- AC-006-07：首次运行或执行输入变化后需确认当前快照；拒绝跨 Workspace 路径和非授权入口。
- AC-006-08：取消、超时清理进程树并记载退出状态；副作用状态未知时保留 UNKNOWN/UNRESOLVED。
- AC-006-09：测试和 Runtime 结果关联实际源码/依赖版本；源码或契约变化后旧证据不得继续作为当前版本的验证结论。
- AC-006-10：动态执行（若目标 Host / Runtime 正式支持）记录本次临时代码快照、输入、权限、环境和 Run 结果；不将本次成功推导为持久 Procedure 已验证。
- AC-006-11：Runtime / Host 未提供动态执行 API 或隔离边界时明确显示 NOT_AVAILABLE / BLOCKED，不使用普通终端执行冒充正式 Runtime 动态执行。

## 依赖
Python toolchain / pytest；ca-runtime-next 实际 Runtime/CLI/API 实现与 Trace/Output contract；DSH Host 受控命令执行与权限审批。

## 证据
设计 Issue：#1；实施 Issue / PR / Commit 未创建；AC 全部 NOT_RUN。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立不含自建 Compiler 的验证需求 | Python-native 作者模型改用标准工具链 | IR-005；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | 范围、授权、AC | 聚焦执行并定义信任和进程处理 | 明确导入与执行之间的授权边界 | PR #2；P2-07、P2-08 |
| 2026-12-03 | 0.1.2 | GPT-6.2 | 范围、AC | 补充动态调用快照、源码版本证据和无沙箱阻塞条件 | 对齐 IR-008 / FD-004 的两种执行模式 | FD-004、FD-008；SR-009 |
| 2026-12-03 | 0.1.3 | Codex | 范围、边界 | 明确当前动态执行阻塞及权限边界 | 对齐 FD-008、SR-005 和 SR-009 | PR #6 |
| 2026-12-03 | 0.1.4 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
