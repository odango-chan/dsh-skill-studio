# 最终整合构建 · 真实 Windows GUI 证据（2026-12-09）

本目录是 [`docs/evidence/integration/README.md`](../../integration/README.md) §5 的原始证据。
所有文件由 `vscode-extension/test/gui/acceptance.cjs`（CDP 驱动真实 VS Code Desktop）在
最终构建上生成；命令通过真实 Command Palette 执行，断言读取真实 workbench DOM 与 DSH frame。

## 环境

- Windows 11 x64
- VS Code Desktop `1.149.0`（commit `fd90a6deb0`）
- DSH `0.2.2-rc.5`
- 扩展 `odango-chan.skill-studio 0.4.0`，由 **`d98bdc1`** 源码打包的 VSIX
  （133884 bytes，SHA-256 `F93F7D874D76D88C395279EB9F5338CB8385AA6403C3607DFBE479D9CEB878F9`）
  安装到隔离 `--user-data-dir` / `--extensions-dir`
- 两个独立验收 profile：`C:\dsh-reg2`（多步序列，含多窗口/Stop 等状态扰动）
  与 `C:\dsh-reg3`（干净 profile，复跑 restart / theme）

## 多步序列（`C:\dsh-reg2`，CDP 9438）

| 文件 | 内容 | 结果 |
|---|---|---|
| `rerun-chatOpen.json` | Secondary Side Bar 打开真实 DSH、绑定工作区 | 3/3 PASS |
| `08-real-agent-reply.png` | 真实 Agent 回复窗口截图 | 证据 |
| `rerun-agent.json` / `conversation.txt` | `BLUE_42` 真实对话轮次 | 1/1 PASS |
| `rerun-restartLifecycle.json` / `17-wrapper-gone-two-restarts.png` | 只杀 launcher wrapper；两次真实 Extension Host 重启 | 3/4（见主记录 §5.2 说明） |
| `12-two-windows.png` / `windows.json` / `two-windows.json` / `rerun-twoWindows.json` | 两个窗口、两个 DSH 实例的隔离与关闭 | 3/4（隔离 2/2 PASS；关闭清理 PARTIAL） |
| `13-after-reload.png` / `rerun-reloadHost.json` | 普通 Extension Host reload 后同实例、同 Session | 2/2 PASS |
| `15-stop-and-restart.png` / `rerun-stopRestored.json` | Stop 停止已验证进程；重开新实例 | 2/2 PASS |
| `01-workbench-light.png` / `rerun-themeLight.json` | SKILL Studio Light workbench | 1/1 PASS |
| `04-chat-dark.png` / `state-dark.json` / `rerun-themeDark.json` | 首轮深色读取（受多窗口/Stop 状态扰动） | 0/2（由干净复跑取代） |
| `17-markdown-editor-only.png` … `21-non-markdown-no-preview.png` / `rerun-markdown.json` | 原生 Markdown 编辑器 + 侧边预览 + 实时更新 + 关闭/非 Markdown 行为 | 7/7 PASS |
| `rerun-session.json` | 关闭/重开 Chat 保持同一 Session 与实例 | 2/2 PASS |

## 干净 profile 复跑（`C:\dsh-reg3`，CDP 9439）

| 文件 | 内容 | 结果 |
|---|---|---|
| `clean-rerun-restartLifecycle.json` / `clean-17-wrapper-gone-two-restarts.png` | 干净实例上重新执行 wrapper 消失 + 两次重启 | 3/4（实例/PID/Session 一致；对话立即重渲染 PARTIAL） |
| `clean-rerun-themeLight.json` | 浅色 workbench | 1/1 PASS |
| `clean-rerun-themeDark.json` / `clean-state-dark.json` / `clean-04-chat-dark.png` | 深色 DSH token 实时切换（`#15171b` / `#e6ebf2` / `#2c313a`） | 2/2 PASS |

## 复现方式

```powershell
$env:ACCEPT_HOME = "C:\dsh-reg3"   # 短路径；隔离的 user-data / extensions / workspace / evidence
$env:CDP_PORT = "9439"
cd vscode-extension
node test/gui/acceptance.cjs launch
node test/gui/acceptance.cjs chatOpen
node test/gui/acceptance.cjs agent
node test/gui/acceptance.cjs restartLifecycle
node test/gui/acceptance.cjs themeLight
node test/gui/acceptance.cjs themeDark
node test/gui/acceptance.cjs stop
```

验收 profile 由已知可用的 DSH onboarding profile 复制而来（全新 profile 首次启动会触发 DSH 的
workspace picker 502，与本扩展无关；这是既有环境限制）。
