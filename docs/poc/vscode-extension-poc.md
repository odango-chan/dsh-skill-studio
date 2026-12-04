# SKILL Studio for VS Code — 最小插件 POC

> 状态：增加生命周期诊断、Webview ready 回报和错误页；等待 exact-head CI  
> 分支：`feat/vscode-extension-poc`  
> 基线：`main@b352080c44defda1576108cd7a5a3fcf7dc0571f`

## 1. 本轮目标

只回答一个问题：**我们自己的 SKILL Studio 插件能否直接在 VS Code 中安装、激活并打开一个原生侧栏？**

本轮不接 DSH、不加载 CA Mode、不实现 Workspace 文件读写，不迁移旧 Theia Workbench，也不发布 Marketplace。

## 2. 实现选择

采用一个纯 Web Extension：

- 源码入口：`vscode-extension/extension.js`（CommonJS 源码）。
- 构建入口：`npm run build:web`，使用 esbuild 生成 `dist/web/extension.js`。
- Manifest 的 `browser` 指向打包产物，不提供 Node `main` 入口。
- VSIX 必须包含 `dist/web/extension.js`；`.vscodeignore` 不得导入会排除 `dist/` 的 `.gitignore`。
- VS Code Desktop 同样支持 Web Extension，因此同一份入口可在 Desktop 和 vscode.dev 使用。
- 使用 VS Code 原生 Activity Bar Container + Webview View。
- 视图内容使用 VS Code 主题变量，品牌强调色暂用旧 Studio 绿 `#0C8E7B`。
- 通过命令面板命令打开侧栏。

这样避免在第一轮引入 Node/Web 双实现。本 POC 不设计、不迁移 DSH；DSH 后续按独立重建计划处理。

## 3. 安装与测试路径

### 3.1 Desktop VSIX

```sh
cd vscode-extension
npm install
npm run package:vsix
code --install-extension .\skill-studio-0.1.0.vsix
```

重载 VS Code 后，点击 Activity Bar 的 SKILL Studio 图标，或执行命令 **SKILL Studio: Open**。

### 3.2 自动浏览器测试

```sh
cd vscode-extension
npm install
npx playwright install chromium
npm run test:web
```

`@vscode/test-web` 会启动本地 VS Code for the Web 并在 Chromium 中加载开发中的扩展，测试激活、命令注册和视图打开。它不是微软托管的 vscode.dev 实测。

### 3.3 诊断命令

在 VS Code 命令面板中提供：

- **SKILL Studio: Check Status**：返回结构化生命周期状态。
- **SKILL Studio: Show Diagnostics**：直接打开 SKILL Studio Output Channel 并输出状态快照。
- **SKILL Studio: Retry View**：重新注入 Webview HTML。

生命周期阶段：

| 状态 | 含义 |
|---|---|
| `extension-activated` | 扩展 activate 已执行 |
| `provider-registered` | Webview View Provider 注册成功 |
| `view-resolved` | VS Code 调用了 resolveWebviewView |
| `html-assigned` | 扩展已向 Webview 设置 HTML |
| `rendered` | Webview 页面脚本已运行并主动回报 ready |
| `error` | 初始化或页面脚本报告错误 |

Output Channel 不再要求用户手动从下拉列表查找；执行 Show Diagnostics 会直接打开。

### 3.4 实际 vscode.dev Sideload

vscode.dev 的开发 Sideload 不是从本地文件选择 VSIX，而是从一个浏览器可访问的 HTTPS 扩展目录加载：

1. 安装并信任 mkcert。
2. 执行 `mkcert -install` 与 `mkcert localhost`。
3. 用 `SKILL_STUDIO_TLS_CERT`、`SKILL_STUDIO_TLS_KEY` 启动 `npm run serve:sideload`。
4. 在 vscode.dev 执行 **Developer: Install Extension From Location...**，输入 `https://localhost:5000`。
5. 重载并打开 SKILL Studio 视图。

服务器为资源设置 `Access-Control-Allow-Origin: *` 和 `Cross-Origin-Resource-Policy: cross-origin`。必须在实际浏览器信任本地证书的环境中手工验收。

## 4. 验收矩阵

| 项目 | 方法 | 通过条件 | 当前状态 |
|---|---|---|---|
| Manifest | 静态检查 | `browser` 指向已构建的 Web Worker bundle | 等待 exact-head CI |
| 构建/打包 | `vscode:prepublish` + `vsce package` | 生成且包含 Web bundle 的 VSIX | 等待 exact-head CI |
| Web Extension Host | `@vscode/test-web` + Chromium | 激活、Provider 注册、视图 resolve、HTML 注入、页面 ready 回报及失败状态测试 | 等待 exact-head CI |
| Desktop 安装 | VSIX 安装到桌面 VS Code | Activity Bar 出现 SKILL Studio，侧栏可打开 | 待人工实测 |
| vscode.dev Sideload | HTTPS 本地目录 | vscode.dev 能加载扩展并打开视图 | 待人工实测 |

构建成功不等于 UI 实机验收通过。CI 的 Chromium 结果不等于 vscode.dev Sideload 结果。

## 5. 本次加载故障与修复

用户实测第一版 VSIX 时，Activity Bar 图标出现，但视图一直处于加载状态。复核发现此前测试覆盖不足，并有两个打包问题：

1. `browser` 曾直接指向 CommonJS 源码 `extension.js`，没有按 VS Code Web Extension 的 Web Worker 目标打包；这是当前优先排查的加载问题。
2. 原 `.vscodeignore` 中存在 `dist/**` 规则。改用浏览器 bundle 后，这条规则会把 `dist/web/extension.js` 排除在 VSIX 之外，因此必须同步修正。

修复措施：

- 使用 esbuild 的 `--platform=browser --format=cjs --external:vscode` 构建到 `dist/web/extension.js`。
- 将 `package.json.browser` 指向构建产物。
- 调整 `.vscodeignore`，明确保留浏览器 bundle。
- 加入显式可打开的 SKILL Studio Output Channel，命令为 `SKILL Studio: Show Diagnostics`，不再要求用户在下拉列表中手动寻找。
- 状态分为 `extension-activated`、`provider-registered`、`view-resolved`、`html-assigned`、`rendered` 和 `error`。
- Webview 页面在 DOM ready 后主动回报 `rendered`；扩展宿主只有收到回报才标记页面渲染成功。
- 初始化失败时展示转义后的错误页，不再静默保持加载状态。
- 增加 `SKILL Studio: Check Status` 和 `SKILL Studio: Retry View` 命令。
- 自动测试覆盖生命周期状态迁移、错误页转义及实际 Webview ready 回报。

必须重新打包并安装新 VSIX；此前下载的 artifact 不包含这些修复。

## 7. 当前边界

- 本 POC 只验证 VS Code 原生扩展宿主、Webview 生命周期和诊断能力。
- 不在本阶段设计或迁移 DSH；DSH 后续会独立重建仓库。
- `ca-skill-studio-demo` 的功能盘点与迁移策略属于后续独立工作，不在本 POC 中提前处理。
- 旧 Demo 的 Theia Workbench、旧 Compiler、旧 YAML Procedure Designer 不属于本 POC 的实现范围。
