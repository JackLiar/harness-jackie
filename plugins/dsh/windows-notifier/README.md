# @jackie/dsh-windows-notifier

[English](README.en.md)

要求 DSH 0.4.0-rc.1 及以上 0.4.x（包清单的 `engines.dsh`）。

在 Windows 上弹 toast 通知，让你在 Windows / WSL、DSH 桌面版 / 网页版之间切换时也能及时看到需要处理的事：

| 类型 | 触发 | 行为 |
|---|---|---|
| 需要审批 | `approval/request`（沙箱升级、命令策略 ask、插件安装等） | 弹出通知；在界面里批准或拒绝后通知自动移除 |
| 等待回答 / 计划待审 | `user-questions/request`（`ask_user_question`、`exit_plan_mode`） | 弹出通知；回答后自动移除 |
| 任务完成 / 出错 / 输出上限 / 已阻止 | 根会话的 `turn/end` | 通知进入 Windows 通知中心；同会话的新结果替换旧通知 |

通知标题是 `应用名 · 类型`（如 `DSH · 任务完成`），正文两行：`工作区 · 会话标题` 和一行摘要（审批的工具与原因、问题或计划标题、本轮结果）。`aborted`（你主动停止）与子代理会话不通知；事件来源与 `gnome-notifier` 保持一致。

## 机制

- **Windows 上的 DSH Host**（桌面版或 Windows 上的网页版）：插件直接调用系统自带的 Windows PowerShell 5.1（`powershell.exe`），用 WinRT `ToastNotificationManager` 弹 toast。
- **WSL 里的 DSH Host**：通过 WSL interop 调用 Windows 的同一个 `powershell.exe`（优先 PATH 上的，找不到回退 `/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe`；回退路径假设 Windows 装在 C 盘且使用默认挂载，否则请用 `powershellCommand` 指定）。PowerShell 脚本和内容都通过 `-EncodedCommand` 传入，不需要 Windows 能访问 WSL 里的文件，也不需要常驻 Windows 服务或监听端口；WSL 侧插件从 WSL 自己的插件路径加载即可。
- 每次通知或移除都是一次性 PowerShell 进程（`-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand`），带超时；失败不影响 DSH 的审批、提问或对话。
- **App 身份**：默认在 `com.deepseek.dsh`（DSH 桌面版的开始菜单 AppUserModelID）与 Windows PowerShell 的 AUMID 之间，先按 `Get-StartApps` 的结果挑出已注册的身份再显示（优先 DSH）；都未注册或查询失败时才按顺序尝试。Windows 没装 DSH 桌面版时会使用 Windows PowerShell 身份，不会拿未注册的 AUMID 静默失败。通知设置里会显示为 DeepSeek Harness（或 Windows PowerShell）。可用 `appId` 指定别的已注册 AppID，指定后不再自动筛选。
- **替换和移除**：通知按 key（审批/提问是 `类型:会话`，回合结果是 `completion:会话`）生成固定 group 和 16 字符 tag；同 key 再次显示会替换，审批/提问解决或插件卸载时从 Windows 通知中心移除。
- **常驻**：默认对所有通知使用 `scenario="reminder"`，通知会留在屏幕上直到你处理或关闭（对应 `gnome-notifier` 的 critical）；可用 `sticky` 改成只让决策通知常驻或都不常驻。

## 点击跳转（尽力而为）

通知带有一个动作按钮（任务结果上是“查看结果”，其余是“打开”），点击后按 Host 类型激活：DSH 桌面版通过 `dsh://open` 把已运行的桌面窗口带到前台，不打开浏览器；Windows 网页版和 WSL Host 打开 DSH Web GUI 的 `#dsh-focus=<会话 id>` 链接，插件同时带浏览器半包，Web 页面加载时会按这个 fragment 选中会话。普通通知主体也带 protocol 激活。

- 审批/问题卡片绑定在原来注册应答器的标签页上；新打开的页面只是定位到会话，不保证能回答这一次请求。通知只是提示，不是应答通道。
- WSL 一侧的链接使用 WSL DSH 对外公布的 Web 地址；需要 Windows 能访问 WSL 的 localhost（WSL 的端口转发）才打得开。地址打不开不影响通知本身。
- DSH 桌面版点击后只聚焦窗口，不自动选中会话；`dsh://open` 依赖桌面版启动时注册的 `dsh:` 协议。不需要点击时设 `openOnClick: false`。

## 配置

配置在 profile 的 `cordis.patch.yml` 里覆盖（没有 GUI 配置页；Web profile 的 `patchReload: live` 会即时应用，无法确认时重载插件/刷新页面）：

```yaml
- id: windows-notifier
  name: "@jackie/dsh-windows-notifier"
  config:
    language: zh                 # zh | en，通知文案
    appName: DSH                 # 标题前缀；WSL profile 可设成 "DSH · WSL" 便于区分
    appId: ""                    # 空 = 从 com.deepseek.dsh 与 PowerShell AUMID 中选已注册的
    notifyApprovals: true        # 审批通知
    notifyQuestions: true        # 提问 / 计划评审通知
    notifyCompletions: true      # 回合结束通知
    openOnClick: true            # 生成打开会话的动作
    sticky: all                  # all | decisions | none：哪些通知常驻到处理/关闭
    maxBodyChars: 180            # 摘要字符上限（40–900）
    powershellCommand: ""        # 空 = 自动；Windows 上默认 powershell.exe
```

## 依赖与降级

- Windows 10/11 和 Windows PowerShell 5.1（`powershell.exe`）。Windows 上的 DSH 即使以桌面版运行，Host 调用的 PowerShell 也不受工具沙箱限制；已在本机确认可以创建通知器。
- WSL 需要开启 interop 且能执行 Windows 的 `powershell.exe`；WSL 里找不到时只警告一次，不弹通知，DSH 其他功能不受影响。非 WSL 的 Linux 桌面该插件保持休眠（不弹通知），Linux 桌面请继续使用 `gnome-notifier`。
- AUMID 默认会在显示前确认是否已注册：装了 DSH 桌面版就用它的身份，否则用 Windows PowerShell 的身份。`appId` 可改成别的已注册 AppID。
- Windows 的“勿扰/专注”或关闭对应 App 的通知会抑制横幅；通知文字可能出现在操作中心和锁屏上（工作区/会话标题、工具名、问题/错误文本），注意隐私。

## 安装

Windows 上：

```sh
dsh plugin --profile desktop add /绝对路径/harness-jackie/plugins/dsh/windows-notifier
```

或 Web 的 **Plugins → Add plugin** 填同样的绝对路径。WSL 上请在 WSL 的 DSH profile 里使用 **WSL 里自己的仓库路径**（例如 `/home/<you>/codes/github/harness-jackie/plugins/dsh/windows-notifier`），不要用 `/mnt/d/...` 的 Windows 路径；这样 profile 记录的是 WSL 路径，插件从 WSL 仓库加载。停用/卸载用 Plugins 页开关、同页移除，或对应 profile 的 `dsh plugin remove`。

## 已知限制

- 每个根会话回合结束都会产生一条结果通知（包括很快的回答）；Host 无法判断你是否正看着该会话，可用 `notifyCompletions: false` 关闭。
- 审批与提问必须有已连接的浏览器页面（应答器），且该会话需要能路由到那个页面；否则请求会立即 fail-closed，通知也会移除。
- 桌面版点击通知会聚焦 DSH 窗口但不切换会话；WSL 的 localhost 链接不保证从 Windows 可达。
- 只覆盖审批、用户提问、回合结束三条缝；action card、账号登录等非阻塞交互不通知。
- 通知依赖 Windows 的 App 身份与通知设置；默认使用 DSH 桌面版的 AppID 时，通知会按 DeepSeek Harness 的权限/开关管理。

## 测试

```sh
node --test plugins/dsh/windows-notifier/test/*.mjs
```

## 配置存放

没有需要持久化的插件状态；所有行为由 profile 的插件配置决定。
