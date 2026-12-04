# F06 Diagnostics & Testing

> 版本：0.1.1 · 状态：DRAFT · 日期：2026-12-04

关联需求见 [SR-006](../SR/SR-006-%E8%AF%8A%E6%96%AD%E6%B5%8B%E8%AF%95%E4%B8%8ERuntime%E9%9B%86%E6%88%90.md)。

当前证据：Runtime 有独立原型。Studio 中的工具执行和 Runtime 验收仍为 NOT_RUN。

## F06.01 Python 静态诊断与来源定位

按来源、严重性、文件版本和范围展示诊断。点击进入 F02；已失效的位置要求重新检查。

## F06.02 ruff / pytest 用户触发执行

用户选择固定工具入口与包，Host 校验作用域、快照和授权后启动。记录工作目录、版本、退出码和输出；超时/取消清理进程树。

## F06.03 CA Runtime 真实 Run 结果

Host 将已绑定 Procedure 交给目标 Runtime。缺入口时显示 NOT_AVAILABLE；接口返回后展示真实 Run，保留 UNKNOWN 或 UNRESOLVED。

## F06.04 Evidence / Receipt / Outcome 展示边界

展示目标 Runtime 返回的 Outcome、Verdict、Evidence 与 Receipt。操作提交后仍须检查目标后置条件，输入或依赖变化后旧证据仅供历史查看。

## 检查结果与运行详情

从当前 Skill 的检查入口选择静态检查、测试或 Runtime。启动前显示工作目录、输入快照和执行入口，用户可确认或返回。进行中显示当前步骤与取消操作；结束后在 Inspector 展示来源、退出状态、证据引用及可定位的错误。Runtime 缺失时禁用执行，显示缺失项；选择已有 Run 可查看对应版本的历史结果。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。
