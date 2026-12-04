# F05 Language Services

> 版本：0.1.2 · 状态：DRAFT · 日期：2026-12-04

关联需求见 [SR-003](../SR/SR-003-Python%E8%AF%AD%E8%A8%80%E6%9C%8D%E5%8A%A1%E4%B8%8E%E8%AF%8A%E6%96%AD.md)。

当前证据：Editor LSP 和未保存内容诊断待验收。

## F05.01 Python / Markdown 高亮

打开 Python 或 Markdown 后按文件类型加载相应语法高亮；即使语言服务器不可用，基础文本编辑仍可继续。

## F05.02 Python LSP：诊断、补全、Hover、Definition、References

Host 按 Workspace 管理 Python 语言服务器；Editor 同步文档及版本。按位置请求补全、Hover、定义和引用，丢弃过期响应，断线后重送已打开文档。

## F05.03 Skill metadata / entry-point awareness

检查 frontmatter 和目标 Runtime 认可的入口，给出可定位的诊断。按所选契约判断哪些入口必需，避免把可选脚本缺失报成错误。

## 编辑器内的语言反馈

补全在光标处展开，Hover 显示实际符号说明，跳转后可返回原位置。诊断同时显示于行内和问题列表；选中问题定位对应文件版本。服务器重启或断开时状态栏标明语言服务状态，旧版本结果随文档切换撤下。

## Editor 与语言服务器接线

沿用 SR-003 的 Pyright 候选方案。Host 按 Workspace 启停语言服务器，以 stdio 承载 LSP，将受权 Client 的文档 URI 映射到同一根。打开、编辑、关闭分别同步 didOpen、didChange、didClose。Client 记录文档版本和请求身份；丢弃其他 Workspace、旧文档版本和已关闭标签的诊断与位置。服务重启时按当前缓冲重发已打开文档。验证补全和跳转应包含未保存的符号修改。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。

2026-12-04 · 0.1.2 · 补充实现边界、数据流与验证路径。
