# @jackie/dsh-windows-notifier

[中文](README.md)

Requires DSH 0.4.0-rc.1 or later in the 0.4.x line (see `engines.dsh` in `package.json`).

Shows Windows toast notifications so you notice work that needs you while moving between Windows and WSL, and between the DSH desktop and web apps:

| Type | Trigger | Behavior |
|---|---|---|
| Approval needed | `approval/request` (sandbox escalation, command-policy asks, plugin installs) | Shows a toast; removes it when you allow or reject in the UI |
| Answer needed / Plan review | `user-questions/request` (`ask_user_question`, `exit_plan_mode`) | Shows a toast; removes it after the answer |
| Turn completed / failed / output limit / blocked | `turn/end` of a root Session | Keeps the notice in Windows notification center; a newer result for the same Session replaces it |

The title is `app name · type` (for example `DSH · Turn completed`); the body has `workspace · session title` and a one-line summary (tool and reason for approvals, question or plan title, turn result). `aborted` turns and subagent Sessions are not announced; the event set matches `gnome-notifier`.

## How it works

- **A DSH Host on Windows** (desktop or web) starts the built-in Windows PowerShell 5.1 (`powershell.exe`) and shows a WinRT toast through `ToastNotificationManager`.
- **A DSH Host inside WSL** calls the same `powershell.exe` through WSL interop (the one on PATH, falling back to `/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe`; the fallback assumes Windows is on C: with default mounts, otherwise set `powershellCommand`). The PowerShell script and its content travel through `-EncodedCommand`, so Windows never needs to read files from the WSL filesystem, and there is no background Windows service or listening port; the WSL plugin can live at a WSL path.
- Every show or removal is a one-shot PowerShell process (`-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand`) with a timeout. Failures never affect DSH's approvals, questions, or conversations.
- **App identity**: by default it checks `Get-StartApps` and picks a registered identity between `com.deepseek.dsh` (the DSH desktop app's Start Menu AppUserModelID, preferred) and Windows PowerShell's AUMID before showing the toast; only when neither is registered or the lookup fails does it try them in order. Without the DSH desktop app installed it uses the Windows PowerShell identity instead of failing silently under an unregistered AUMID. Notifications appear under DeepSeek Harness (or Windows PowerShell) in Windows settings. Set `appId` to another registered ID if you prefer; an explicit ID is not filtered.
- **Replace and remove**: each key (`type:session` for decisions, `completion:session` for results) maps to a fixed group and a 16-character tag. Showing the same key again replaces the notice; resolving an approval/question or unloading the plugin removes it from Windows notification center.
- **Staying visible**: by default every notice uses `scenario="reminder"` and stays on screen until you handle or dismiss it (the Windows counterpart of `gnome-notifier`'s critical urgency). Set `sticky` to keep only decisions or none on screen.

## Click-through (best effort)

A toast action (“View result” for turn results, “Open” otherwise) activates by Host kind: the DSH desktop app is brought to the front through `dsh://open` without opening a browser; the Windows Web profile and a WSL Host open the DSH Web GUI URL with `#dsh-focus=<session id>`, and the bundle also ships a browser half that selects that Session when the page loads. The toast body also carries protocol activation.

- Approval and question cards belong to the original browser tab that registered the answerer; a newly opened tab may show the Session but may not be able to answer this request. The toast is a prompt, not an answer channel.
- A WSL URL is the Web address the WSL DSH advertises; Windows must be able to reach WSL's localhost (WSL port forwarding) for it to open. Notifications still work when the link does not.
- For the DSH desktop app the click only focuses the window and does not select the Session; `dsh://open` relies on the `dsh:` protocol the desktop app registers at startup. Set `openOnClick: false` if you do not need it.

## Configuration

Override settings in the profile's `cordis.patch.yml` (there is no GUI configuration page; a Web profile's `patchReload: live` applies them immediately, otherwise reload the plugin or refresh the page):

```yaml
- id: windows-notifier
  name: "@jackie/dsh-windows-notifier"
  config:
    language: zh                 # zh | en notification copy
    appName: DSH                 # title prefix; a WSL profile may use "DSH · WSL"
    appId: ""                    # empty = registered pick of com.deepseek.dsh or PowerShell AUMID
    notifyApprovals: true
    notifyQuestions: true
    notifyCompletions: true
    openOnClick: true            # add the open-Session action
    sticky: all                  # all | decisions | none
    maxBodyChars: 180            # detail budget (40–900)
    powershellCommand: ""        # empty = automatic; powershell.exe on Windows
```

## Requirements and degradation

- Windows 10/11 with Windows PowerShell 5.1. The Host process spawns PowerShell outside DSH's tool sandbox; a toast notifier was confirmed to be creatable from a normal process on this machine.
- WSL needs interop enabled and a runnable Windows `powershell.exe`. When it is unavailable the plugin warns once, shows no toasts, and leaves the rest of DSH unaffected. On non-WSL Linux the plugin stays dormant; keep using `gnome-notifier` for Linux desktops.
- By default the AppID is checked for registration before a toast is shown: the DSH desktop app's identity when it is installed, otherwise Windows PowerShell's. Set `appId` to another registered ID if needed.
- Windows Focus Assist and the per-app notification setting can suppress banners. Notification text can appear in Action Center and on the lock screen (workspace/session titles, tool names, question or error text), so treat it as visible content.

## Install

On Windows:

```sh
dsh plugin --profile desktop add /absolute/path/harness-jackie/plugins/dsh/windows-notifier
```

Alternatively use **Plugins → Add plugin** with the same absolute path. On WSL, use the **WSL checkout's own path** in the WSL DSH profile (for example `/home/<you>/codes/github/harness-jackie/plugins/dsh/windows-notifier`), not a `/mnt/d/...` Windows path, so the profile links to the WSL repository. Disable or remove it on the Plugins page or with the profile's `dsh plugin remove`.

## Known limitations

- Every root Session turn end produces a result notification (including quick answers); the Host cannot tell whether you are looking at that Session. Set `notifyCompletions: false` to turn them off.
- Approvals and questions need a connected browser page (answerer) that the Session can route to; otherwise the request fails closed immediately and its notice is removed.
- Clicking a desktop notification focuses the DSH window but does not switch Sessions; WSL localhost links are not guaranteed to be reachable from Windows.
- Only approvals, user questions, and turn endings are covered. Action cards, account sign-in, and other non-blocking interactions are not announced.
- Notifications depend on Windows app identity and notification settings; with the default DSH AppID they are managed under DeepSeek Harness permissions/switches.

## Tests

```sh
node --test plugins/dsh/windows-notifier/test/*.mjs
```

## Configuration storage

The plugin keeps no persistent state; all behavior comes from the profile's plugin configuration.
