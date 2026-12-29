# @jackie/dsh-session-delete

[中文](README.md)

Permanently delete a DSH Session from the sidebar: the trash button after Archive and the matching context-menu item are unchanged, but confirmation now calls DSH's official `workspaceRegistry.deleteSession()`. DSH 0.4 provides the deletion API without a built-in Session delete button, so this plugin supplies that UI and also releases the idle-Agent write handles that DSH 0.4.0-rc.1's Session controller leaves behind.

## Entry points

- **Row hover**: the trash button follows the Archive button (Archive order 100, delete order 110).
- **Context menu**: “Delete session” follows “Archive session”, marked as a red danger item.
- The Session currently being viewed never shows a delete entry; a direct request against it is rejected too.

## Behavior

- Deletion goes through DSH's `workspaceRegistry.deleteSession()`: running Sessions/Agents are stopped and released first, then the stored history and the Workspace registry records are removed. The root Session's subagent and side-chat descendants are removed with it, following DSH's official semantics.
- Sessions opened or created after this plugin loaded need no restart or deferred cleanup; confirmation starts the official deletion flow immediately. The plugin first releases the Agent write handles it recorded for that deletion set (see “Compatibility release”).
- The Session currently being viewed is never deleted; when a target's deletion set would include the current Session (for example, the current Session is one of its subagents), the entry is hidden and the Host refuses it too.
- If the Session is still owned after releasing those handles (for example, another DSH process holds it, or its Agent predates the plugin), or when the persistence backend cannot delete Sessions or the release times out, the deletion is refused with an error instead of reporting success.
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

Enable it on the Plugins page, then **refresh the page** (the Client bundle must reload). After enabling or updating the plugin, **restart DSH once**: Agent handles opened before that restart are not observed by the newly loaded plugin; Agents created or resumed afterwards are covered by the compatibility release.

## Security

- The Client calls `POST /__jackie/session-delete` from the authenticated same-origin page; the WebServer enforces `auth: 'required'` before dispatch, and the Host has no old `connection.admit(req)` fallback.
- The Host passes the Session id to DSH's official deletion entry point. For the compatibility release it also wraps Agent creation methods and releases the recorded handles when a deletion started by this plugin dispatches `workspace/session-stop`. The plugin does not join, rename, or delete Session directories itself; DSH still validates existence, origin, backend support, and write locks.
- Deletion is irreversible; use Archive for a reversible hide.

## Compatibility release (DSH 0.4.0-rc.1)

DSH 0.4.0-rc.1's Session controller discards the `AgentHandle` after resuming a Session, so an idle Agent keeps its Session write lock until DSH exits. The `workspace/session-stop` dispatch that the official deletion uses before taking write locks only cancels running turns. As a result, deleting a Session that was opened during this DSH run but is idle fails with `SessionAlreadyOwnedError`.

The plugin wraps `create`, `resume`, and `createFromData` on the `agents` service and records the returned handles. Only when **this plugin's own deletion** dispatches `workspace/session-stop` does it release the still-live recorded Agents in that deletion set; DSH then takes the write locks and deletes the history. Archive and other stop flows are unaffected.

This is a workaround for DSH 0.4's internal `AgentRegistry` shape (its methods must live on the service prototype). If a DSH upgrade changes that shape, the plugin logs a warning and falls back to “restart, then delete”. It releases only known handles **in this process**; a write lock held by another DSH process still ends only when that process exits.

## Compatibility

- Requires DSH 0.4.0-rc.1 or later in the 0.4.x line (`engines.dsh` in `package.json`).
- Uses the 0.4 `workspaceRegistry.deleteSession()`; DSH 0.2/0.3 are no longer supported.
- `.dsh-delete-pending` markers from earlier versions receive one-time cleanup; new deletions never write them.
- The compatibility release depends on the `AgentRegistry` service prototype methods; if a later 0.4.x release fixes the controller itself and changes this structure, recheck whether this layer is still needed.

## Limits

- The current Session, and any ancestor Session whose deletion would remove it, cannot be deleted.
- Deleting a subagent while its creator still exists is refused by DSH; it is deleted with the root Session that created it.
- Agent handles that already existed before the plugin loaded are not recorded; restart DSH before deleting such a Session. If DSH keeps running after the plugin is enabled or updated, Sessions opened earlier may remain occupied.
- Deletion is refused while another process holds the Session's write lock, and when the persistence backend does not support deletion (for example the SQLite backend).
- If the plugin is disabled or uninstalled, legacy markers are not cleaned; enabling it again processes them at startup.
- Meaningful in the Web profile only.

## Test

```sh
node --test test/*.mjs
```
