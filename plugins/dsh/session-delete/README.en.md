# @jackie/dsh-session-delete

[中文](README.md)

Permanently delete a DSH Session from the sidebar: the trash button after Archive and the matching context-menu item are unchanged, but confirmation now calls DSH's official `workspaceRegistry.deleteSession()`. DSH 0.4 provides the deletion API without a built-in Session delete button, so this plugin supplies that UI.

## Entry points

- **Row hover**: the trash button follows the Archive button (Archive order 100, delete order 110).
- **Context menu**: “Delete session” follows “Archive session”, marked as a red danger item.
- The Session currently being viewed never shows a delete entry; a direct request against it is rejected too.

## Behavior

- Deletion goes through DSH's `workspaceRegistry.deleteSession()`: running Sessions/Agents are stopped and released first, then the stored history and the Workspace registry records are removed. The root Session's subagent and side-chat descendants are removed with it, following DSH's official semantics.
- Running Sessions no longer need a restart or deferred cleanup; confirmation starts the official deletion flow immediately.
- The Session currently being viewed is never deleted; when a target's deletion set would include the current Session (for example, the current Session is one of its subagents), the entry is hidden and the Host refuses it too.
- If another process owns the Session, the persistence backend cannot delete Sessions, the release times out, or a write lock remains held, the deletion is refused with an error instead of reporting success.
- Markers left by older plugin versions (`.dsh-delete-pending`) are migrated when the plugin starts: archived Sessions are deleted through the official API, and unarchived Sessions only lose the marker.
- Attachments, workspace files, and Git worktrees are not deleted with the Session; subagent and side-chat logs are deleted with their root Session.
- Deletion is irreversible; use Archive to hide a Session instead.

## Install

```sh
dsh plugin --profile web add /abs/path/to/plugins/dsh/session-delete
```

or a pinned Git subdirectory:

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40-char-commit>&path:/plugins/dsh/session-delete'
```

Enable it on the Plugins page, then **refresh the page** (the Client bundle must reload).

## Security

- The Client calls `POST /__jackie/session-delete` from the authenticated same-origin page; the WebServer enforces `auth: 'required'` before dispatch, and the Host has no old `connection.admit(req)` fallback.
- The Host only passes the Session id to DSH's official deletion entry point. DSH validates existence, origin, backend support, and write locks; the plugin no longer joins or deletes Session directories itself.
- Deletion is irreversible; use Archive for a reversible hide.

## Compatibility

- Requires DSH 0.4.0-rc.1 or later in the 0.4.x line (`engines.dsh` in `package.json`).
- Uses the 0.4 `workspaceRegistry.deleteSession()`; DSH 0.2/0.3 are no longer supported.
- `.dsh-delete-pending` markers from earlier versions receive one-time cleanup; new deletions never write them.

## Limits

- The current Session, and any ancestor Session whose deletion would remove it, cannot be deleted.
- Deleting a subagent while its creator still exists is refused by DSH; it is deleted with the root Session that created it.
- Deletion is refused while another process holds the Session's write lock, and when the persistence backend does not support deletion (for example the SQLite backend).
- If the plugin is disabled or uninstalled, legacy markers are not cleaned; enabling it again processes them at startup.
- Meaningful in the Web profile only.

## Test

```sh
node --test test/*.mjs
```
