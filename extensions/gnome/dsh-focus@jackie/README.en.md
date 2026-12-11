# DSH Focus (GNOME Shell extension)

[中文](README.md)

Make a DeepSeek Harness notification click **return to Edge's workspace without opening a new tab**.

DSH Web has no URL routing, and Wayland has no unprivileged API to activate another application's window. This extension runs inside GNOME Shell and calls `Main.activateWindow(window)`; GNOME switches to the window's workspace and raises it.

## What it does

- Exposes `org.jackie.DshFocus` on the session bus at `/org/jackie/DshFocus`:
  - `Activate(title, appId) -> result`: prefer a window of `appId` whose title contains `title`; otherwise scan every workspace by title; otherwise focus the app's most recent window. `result` is `window`, `app`, or `none`.
  - `Ping() -> version`: a post-login check that the extension loaded.
- It only activates windows: no shell commands, no file access.
- The DSH side uses the `focusExisting` setting (default on) of `@jackie/dsh-gnome-notifier`; when the extension is unavailable the plugin falls back to `xdg-open` (new tab).

## Install

```sh
bash extensions/gnome/dsh-focus@jackie/install.sh
```

The script copies `metadata.json` and `extension.js` to
`~/.local/share/gnome-shell/extensions/dsh-focus@jackie/` and merges the UUID into
`org.gnome.shell enabled-extensions`. No root is needed.

> **Log out and back in once.** GNOME Shell scans extension directories only at startup, and a Wayland session cannot restart the Shell alone. Until then notification clicks still use `xdg-open` (new tab) without errors.

After logging in:

```sh
gnome-extensions info dsh-focus@jackie
gdbus introspect --session --dest org.jackie.DshFocus --object-path /org/jackie/DshFocus
gdbus call --session --dest org.jackie.DshFocus --object-path /org/jackie/DshFocus --method org.jackie.DshFocus.Ping
```

## Use

1. Keep the DSH page open in Edge (its title is `DeepSeek Harness`) and switch to another GNOME workspace.
2. Click the DSH notification's **Open / View result** action.
3. Edge is focused and its workspace becomes active; **no new tab** is opened.
   - If Edge's active tab is not the DSH page, the title does not match and the extension only focuses Edge's most recent window (still no new tab).
   - If Edge is not running, it returns `none` and the plugin falls back to `xdg-open` to launch it.

## Configuration (DSH plugin side)

```yaml
- id: gnome-notifier
  name: "@jackie/dsh-gnome-notifier"
  config:
    focusExisting: true           # try this extension on click
    titleMatch: DeepSeek Harness  # window-title match
    browserAppId: ''              # empty = the xdg-settings default browser (Edge here)
    openWhenFocused: false        # also open the session URL after focusing (new tab)
```

## Uninstall

```sh
bash extensions/gnome/dsh-focus@jackie/uninstall.sh
```

Disables and removes the extension and its `enabled-extensions` entry; log out or restart the Shell to unload it completely.

## Limits and security

- GNOME Shell only (45+, verified on 48.7).
- With multiple Edge windows the title match wins; otherwise the most recent window is focused, which need not be the one showing the DSH page.
- Focusing does not change the selected Session inside the page: approval/question cards already live there; for a finished turn you may need to pick the Session in the sidebar.
- The session-bus method is visible to the current user; it can only activate title-matched or specified-app windows, so the surface is small, but keep it local.
