# @jackie/dsh-gnome-notifier

[English](README.en.md)

要求 DSH 0.4.0-rc.1 及以上 0.4.x（包清单的 `engines.dsh`）。

在 GNOME 桌面弹通知，让你切到别的工作区时也能及时看到 DeepSeek Harness 需要你处理的事：

| 类型 | 触发 | 行为 |
|---|---|---|
| 需要审批 | `approval/request`（沙箱升级、命令策略 ask、插件安装等） | 弹出通知；在界面里批准或拒绝后通知自动关闭 |
| 等待回答 / 计划待审 | `user-questions/request`（`ask_user_question`、`exit_plan_mode`） | 弹出通知；回答后自动关闭 |
| 任务完成 / 出错 / 输出上限 / 已阻止 | 根会话的 `turn/end` | 通知进入通知中心，带“查看结果”动作；同会话的新结果会替换旧通知 |

通知正文包含**工作区 · 会话标题**和一行摘要（审批的工具与原因、问题文本、计划标题或本轮结果）。`aborted`（你主动停止）与子代理会话不通知。

关于“通知是否常驻”：默认使用 freedesktop 的 `urgency=critical`。GNOME Shell 对 critical 通知不设置自动收起超时，横幅会一直留在屏幕上，直到你处理或手动关闭；普通通知才会几秒后收起。critical 会绕过“请勿打扰”，也可能出现在锁屏。可用配置项 `critical` 改成只让决策通知常驻（`decisions`）或恢复普通通知（`none`）；`expire_timeout` 仍会随通知发送，作为遵守该字段的通知服务的兼容提示。

## 点击跳转（尽力而为）

通知的“打开 / 查看结果”动作有两种路径：

1. **已安装并启用可选的 GNOME Shell 扩展**（[extensions/gnome/dsh-focus@jackie](../../../extensions/gnome/dsh-focus@jackie/README.md)）：插件通过 D-Bus 请求扩展调用 `Main.activateWindow`，聚焦已有的 Edge 窗口并切到它所在的工作区，**不打开新标签页**。
2. **扩展不可用/未加载**：回退 `xdg-open <Web GUI 地址>#dsh-focus=<会话 id>`，在 Edge 里新开标签页并激活其窗口/工作区；插件自带的浏览器半读取 fragment 并选中会话。

扩展安装：`bash extensions/gnome/dsh-focus@jackie/install.sh`，然后**注销并重新登录一次**（GNOME Shell 只在启动时扫描扩展目录）。登录前点击通知仍是第 2 种行为，不会报错。

限制：

- 扩展未加载时行为同旧版：会新开标签页。
- 有多个 Edge 窗口时，扩展优先按标题（`DeepSeek Harness`）命中；否则聚焦 Edge 的最近窗口，不一定正好是含 DSH 页的窗口。
- 聚焦**不会改变页面内的会话选择**：审批/提问卡片本来就在那个页面；任务完成时页面可能停在其他会话，需要你在侧栏点一下目标会话。想让点击后仍打开会话 URL（会新开标签页），设 `openWhenFocused: true`。
- 审批卡片/问题卡片绑定在原来注册应答器的标签页上；回退路径的新标签页保证落到正确的会话页面，但不一定能直接回答这一次请求。

## 配置

配置项在 profile 的 `cordis.patch.yml` 里覆盖（没有 GUI 配置页；Web profile 的 `patchReload: live` 会即时应用，无法确认时重载/重启插件即可）：

```yaml
- id: gnome-notifier
  name: "@jackie/dsh-gnome-notifier"
  config:
    language: zh                 # zh | en，通知文案
    notifyApprovals: true        # 审批通知
    notifyQuestions: true        # 提问 / 计划评审通知
    notifyCompletions: true      # 回合结束通知
    openOnClick: true            # 生成“打开 / 查看结果”动作
    focusExisting: true          # 优先用 DSH Focus 扩展聚焦已有窗口（不开标签页）
    titleMatch: DeepSeek Harness # 扩展查找的窗口标题
    browserAppId: ""             # 空 = xdg-settings 的默认浏览器（当前是 Edge）
    openWhenFocused: false       # 聚焦成功后是否仍打开会话 URL（会新开标签页）
    critical: all                # all | decisions | none：哪些通知 critical 常驻
    appName: DSH                 # 通知标题前缀
    icon: ""                     # 空 = 使用包内 icon.svg；也可填主题图标名
    gdbusCommand: gdbus          # 发送 / 关闭通知
    monitorCommand: dbus-monitor # 监听点击信号
    openCommand: xdg-open        # 打开页面
    maxBodyChars: 180            # 摘要字符上限（40–900）
    maxPending: 12               # 同时跟踪的通知数，超出时优先关掉完成通知
```

## 依赖与降级

- 需要 Linux 桌面会话（GNOME Shell 或其他支持 freedesktop 通知的桌面）、`gdbus`、`dbus-monitor`、`xdg-open`，以及可访问的 D-Bus 会话总线。
- 不依赖 `notify-send`；通知走 `org.freedesktop.Notifications`。
- 缺少二进制时的表现不同：
  - 没有 D-Bus、没有通知服务或 `gdbus` 缺失：通知完全不出现，只记录一次告警，不影响 DSH 其他功能；
  - `dbus-monitor` 缺失：通知照常出现，但点击不会跳转（告警一次）；
  - `xdg-open` 缺失：通知照常出现，但点击无法打开页面（告警一次）。
- 通知服务重启后，点击监听会按退避重连（最长 30 秒），旧的 id 映射会清空。

## 安装

```sh
dsh plugin --profile web add /绝对路径/plugins/dsh/gnome-notifier
```

或固定 commit 的 Git 子目录：

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40位commit>&path:/plugins/dsh/gnome-notifier'
```

也可用 Web 的 **Plugins → Add plugin**。停用/卸载：Plugins 页开关、同页移除，或
`dsh plugin --profile web remove @jackie/dsh-gnome-notifier`。

## 已知限制

- 每个根会话回合结束都会产生一条结果通知（包括快速回答）；Host 无法判断你是否正看着该会话，可用 `notifyCompletions: false` 关闭。
- 审批与提问必须有已连接的浏览器页面（应答器），且该会话需要能路由到那个页面；否则请求会立即 fail-closed，通知也会随即关闭。通知只是提示，不是应答通道。
- 锁屏通知会显示命令/问题文本，以及工作区、会话标题和回合错误信息（隐私）。
- 只覆盖审批、用户提问、回合结束三条缝；action card、账号登录等非阻塞交互不通知。
- 仅 Linux；WSL 通常没有桌面 D-Bus，会静默降级。浏览器半依赖 DSH Web 客户端（`ui-workspace`、`session-controller`），在缺少它们的组合里不会生效。

## 配置存放

没有需要持久化的插件状态；所有行为由 profile 的插件配置决定。
