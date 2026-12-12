# DSH Focus（GNOME Shell 扩展）

[English](README.en.md)

让 DeepSeek Harness 的桌面通知“点一下就回到 Edge 所在的工作区”，**不再新开标签页**。支持 GNOME Shell 42–48：42–44 使用 legacy 变体，45+ 使用 ES module 变体，安装脚本会自动选择。

DSH Web 没有 URL 路由，Wayland 下也没有非特权 API 能激活别的应用的窗口。这个扩展运行在 GNOME Shell 进程内，调用 `Main.activateWindow(window)`：GNOME 会自动切到该窗口所在工作区并把它提到前台。

## 它做什么

- 在会话总线上提供 `org.jackie.DshFocus`，对象路径 `/org/jackie/DshFocus`：
  - `Activate(title, appId) -> result`：优先在 `appId`（浏览器桌面 id）的窗口里找标题包含 `title` 的窗口；找不到就遍历所有工作区按标题找；再不行就聚焦该应用的最近窗口。`result` 为 `window` / `app` / `none`。
  - `Ping() -> version`：登录后用于确认扩展已加载。
- 只做窗口激活，不执行任何命令、不读写文件。
- DSH 侧的行為：需要插件 `@jackie/dsh-gnome-notifier` 的 `focusExisting`（默认开启）。扩展不可用时，插件自动回退到 `xdg-open`（会新开标签页）。

## 安装

```sh
bash extensions/gnome/dsh-focus@jackie/install.sh
```

脚本会读取 `gnome-shell --version`，自动选择与当前 Shell 匹配的变体，再复制到
`~/.local/share/gnome-shell/extensions/dsh-focus@jackie/`：

- GNOME Shell 45–48：`metadata.json` + `extension.js`（ES module）。
- GNOME Shell 42–44：`metadata-legacy.json` + `extension-legacy.js`（CommonJS）；
  安装到目标目录时统一改名为 `metadata.json` / `extension.js`。

无法检测版本时按 45+ 变体安装并打印警告；也可以手动指定，例如
`DSH_FOCUS_SHELL_VERSION=42 bash extensions/gnome/dsh-focus@jackie/install.sh`。
脚本会把 UUID 合并进 `org.gnome.shell enabled-extensions`，不需要 root。

> 两个变体只差模块系统，窗口激活逻辑保持逐行一致。修改行为时请同时改
> `extension.js` 与 `extension-legacy.js`；`metadata-legacy.json` 只声明 42–44。

> **需要注销并重新登录一次。** GNOME Shell 只在启动时扫描扩展目录，Wayland 下无法单独重启 Shell。登录前 DSH 通知点击仍是 `xdg-open` 行为（新标签页），不会报错。

登录后验证：

```sh
gnome-extensions info dsh-focus@jackie
gdbus introspect --session --dest org.jackie.DshFocus --object-path /org/jackie/DshFocus
gdbus call --session --dest org.jackie.DshFocus --object-path /org/jackie/DshFocus --method org.jackie.DshFocus.Ping
```

## 使用

1. 在 Edge 里打开 DSH 页面（标题是 `DeepSeek Harness`），切到别的 GNOME 工作区。
2. 点 DSH 的桌面通知“打开 / 查看结果”。
3. Edge 窗口被聚焦并切回它所在的工作区；**不会新开标签页**。
   - Edge 的活动标签不是 DSH 时，标题匹配不到，会退化为“只聚焦 Edge 的最近窗口”（仍然不新开标签页）。
   - Edge 没在运行时返回 `none`，插件回退 `xdg-open` 启动浏览器并打开会话。

## 配置（在 DSH 插件侧）

```yaml
- id: gnome-notifier
  name: "@jackie/dsh-gnome-notifier"
  config:
    focusExisting: true           # 点击时优先尝试本扩展
    titleMatch: DeepSeek Harness  # 窗口标题匹配
    browserAppId: ''              # 空 = 用 xdg-settings 的默认浏览器（当前是 Edge）
    openWhenFocused: false        # 聚焦成功后是否仍打开会话 URL（会新开标签页）
```

## 卸载

```sh
bash extensions/gnome/dsh-focus@jackie/uninstall.sh
```

会禁用并删除扩展、从 `enabled-extensions` 移除 UUID；注销或重启 Shell 后完全卸载。

## 限制与安全

- 只支持 GNOME Shell 42–48：42–44 用 legacy 变体（在 GNOME 42 上开发），45–48 用 ES module 变体（已验证 48.7）；其他桌面不适用。
- 多 Edge 窗口时优先按标题命中，否则聚焦最近窗口，不能保证正好是含 DSH 页的那个。
- 点击后不会改变页面内的会话选择：审批/提问卡片本来就在该页面；任务完成时页面可能停在其他会话，需要你在侧栏点一下目标会话。
- 会话总线上的方法对当前用户可见；它只能激活标题匹配或指定应用的窗口，风险面很小，但仍建议只在本机使用。
