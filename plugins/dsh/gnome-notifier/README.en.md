# @jackie/dsh-gnome-notifier

[中文](README.md)

Requires DSH 0.4.0-rc.1 or later in the 0.4.x line (see `engines.dsh` in
`package.json`).

Desktop notifications from GNOME so you notice DeepSeek Harness work while you are in another workspace:

| Type | Source | Behavior |
|---|---|---|
| Approval needed | `approval/request` (sandbox escalation, policy asks, installs) | Shows a notice; closes when you approve or reject in the UI |
| Answer needed / Plan review | `user-questions/request` (`ask_user_question`, `exit_plan_mode`) | Shows a notice; closes when answered |
| Turn completed / failed / output limit / blocked | a root Session's `turn/end` | The notice stays in the notification center with a **View result** action; a new result for the same Session replaces it |

The body carries **workspace · session title** plus one line of detail (tool and reason for approvals, the question text, the plan heading, or the turn outcome). `aborted` turns (you stopped them) and subagent Sessions are not announced.

About persistence: notices default to the freedesktop `urgency=critical`. GNOME Shell applies no auto-hide timeout to critical notifications, so the banner stays on screen until you handle or dismiss it; normal notices hide after a few seconds. Critical bypasses Do Not Disturb and may appear on the lock screen. Set `critical` to `decisions` (only approval/question notices persist) or `none` (normal notices); `expire_timeout` is still sent as a hint for servers that honour it.

## Click-through (best effort)

The **Open / View result** action has two paths:

1. **With the optional GNOME Shell extension installed and enabled** ([extensions/gnome/dsh-focus@jackie](../../../extensions/gnome/dsh-focus@jackie/README.en.md)): the plugin asks it over D-Bus to call `Main.activateWindow`, focusing the existing Edge window and switching to its workspace, **without opening a new tab**.
2. **Without the extension (or when it is not loaded)**: falls back to `xdg-open <Web GUI URL>#dsh-focus=<session id>`, which opens a new tab in Edge, activates its window/workspace, and the browser half selects the Session.

Install the extension with `bash extensions/gnome/dsh-focus@jackie/install.sh`, then **log out and back in once** (GNOME Shell scans extension directories only at startup). Clicks keep using path 2 until then, without errors.

Limits:

- Without the extension loaded, the old behavior remains: a new tab.
- With several Edge windows the extension prefers a title match (`DeepSeek Harness`); otherwise it focuses Edge's most recent window, which need not be the one showing the DSH page.
- Focusing **does not change the Session selected inside the page**: approval/question cards already live there; for a finished turn you may need to pick the Session in the sidebar. Set `openWhenFocused: true` to also open the Session URL (a new tab).
- The approval/question card belongs to the tab that registered the answerer; the fallback new tab lands on the right Session page but may not be able to answer that particular request.
- If the Session is not in the catalog (archived, removed), the page keeps its selection; the fragment stays so a reload can retry.

## Configuration

Override the plugin Config in the profile's `cordis.patch.yml` (no settings page; the Web profile's `patchReload: live` applies edits, reload/restart the plugin if unsure):

```yaml
- id: gnome-notifier
  name: "@jackie/dsh-gnome-notifier"
  config:
    language: en                 # zh | en
    notifyApprovals: true        # approval notices
    notifyQuestions: true        # questions and plan reviews
    notifyCompletions: true      # finished turns
    openOnClick: true            # add the Open / View result action
    focusExisting: true          # prefer the DSH Focus extension (no new tab)
    titleMatch: DeepSeek Harness # window-title match used by the extension
    browserAppId: ""             # empty = xdg-settings default browser (Edge here)
    openWhenFocused: false       # also open the Session URL after focusing (new tab)
    critical: all                # all | decisions | none: which notices persist
    appName: DSH                 # notification title prefix
    icon: ""                     # empty uses the package icon; a theme icon name works too
    gdbusCommand: gdbus          # send and close notices
    monitorCommand: dbus-monitor # observe click signals
    openCommand: xdg-open        # open the page
    maxBodyChars: 180            # detail budget, 40–900
    maxPending: 12               # tracked notices; finished-turn notices are evicted first
```

## Requirements and degradation

- A Linux desktop session (GNOME Shell or another desktop serving freedesktop notifications), `gdbus`, `dbus-monitor`, `xdg-open`, and a reachable D-Bus session bus.
- No `notify-send` dependency; notifications go through `org.freedesktop.Notifications`.
- What happens when a binary is missing:
  - no D-Bus, no notification service, or no `gdbus`: no notices at all, one warning, DSH keeps working;
  - no `dbus-monitor`: notices still appear, but clicking does not navigate (one warning);
  - no `xdg-open`: notices still appear, but clicking cannot open the page (one warning).
- After a notification-daemon restart the click monitor reconnects with backoff (capped at 30 seconds) and drops its stale id mappings.

## Install

```sh
dsh plugin --profile web add /abs/path/to/plugins/dsh/gnome-notifier
```

or a pinned Git subdirectory:

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40-char-commit>&path:/plugins/dsh/gnome-notifier'
```

The Web UI's **Plugins → Add plugin** accepts both. Disable or remove it from the Plugins page, or run
`dsh plugin --profile web remove @jackie/dsh-gnome-notifier`.

## Known limitations

- Every finished root-Session turn produces a result notice, including quick answers; the Host cannot tell whether you are looking at that Session. Disable with `notifyCompletions: false`.
- Approvals and questions need a connected browser page (the answerer) that the Session routes to; otherwise the request fails closed immediately and the notice closes with it. The notice is advisory, not an answer channel.
- Lock-screen notifications show command/question text plus workspace and Session titles and turn error messages.
- Only approvals, user questions, and turn ends are covered; action cards and sign-in flows are not.
- Linux only; WSL usually has no desktop D-Bus and degrades silently. The browser half needs `ui-workspace` and `session-controller` in the client composition.

## Storage

The plugin keeps no state; behavior comes entirely from its profile configuration.
