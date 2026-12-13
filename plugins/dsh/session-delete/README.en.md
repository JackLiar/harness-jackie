# @jackie/dsh-session-delete

[中文](README.md)

Permanently delete a DSH Session from the sidebar. A trash button appears after Archive in the row hover strip, and the same action sits after Archive in the context menu; both ask for confirmation and then remove the Session's log directory.

## Entry points

- **Row hover**: the trash button follows the Archive button (Archive order 100, delete order 110).
- **Context menu**: “Delete session” follows “Archive session”, marked as a red danger item.
- The Session currently being viewed never shows a delete entry; a direct request against it is rejected too.

## Behavior

- **Cold Session** (no resident Agent): stop/archive → delete `~/.dsh/sessions/<cwd>/<sessionId>/` → unarchive → remove from the list. Immediate and irreversible.
- **Session with a resident Agent (including running work)**: stop and archive first, remove the row immediately, and write `.dsh-delete-pending` inside its directory. The plugin removes the directory on the **next DSH start**. Unarchiving the Session before that restart cancels the deletion and keeps the log.
- The current Session is never routed through either path.
- Only the **Session log directory** is deleted; attachments, workspace files, Git worktrees, and subagent session logs are not (worktrees are reclaimed by the archive flow).
- The search index reconciles on the next search; the sidebar list scans persistence, so a deleted Session does not return after refresh or restart.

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

- The Client calls `POST /__jackie/session-delete` from the authenticated same-origin page; the Host checks it with `ctx.connection.admit(req)`.
- The Host only deletes a persistence-reported directory whose name exactly matches the Session id, and rejects roots, relative paths, and mismatched directories.
- Deletion is irreversible; use Archive for a reversible hide.

## Compatibility

- **DSH 0.3.0+**: the WebServer authenticates before dispatch and passes the `peer` as the handler's third argument; the plugin uses it and no longer calls `connection.admit()` on the `IncomingMessage`.
- **DSH 0.2.x**: older carriers pass no `peer`, so the plugin falls back to the original `connection.admit(req)` check.
- **0.3.0 bare-UUID Sessions**: subagent Sessions use a bare UUID instead of a `session-` prefix; the delete endpoint and directory guard accept both `session-<suffix>` and bare UUIDs, and the directory name must still exactly match the Session id.
- A deletion that returns an **empty 400** right after upgrading to 0.3.0 is this authentication-parameter mismatch; the current code handles it.

## Limits

- Cleanup for resident Agents is deferred to the next DSH start because DSH exposes no public Agent disposer to plugins; deleting immediately could be overwritten by a still-resident Agent.
- One Session at a time; subagent Sessions, attachments, and backups are out of scope.
- Disabling or uninstalling the plugin stops queued cleanup until it is enabled again and DSH restarts.
- Needs the Host's Node filesystem access; meaningful in the Web profile only.

## Test

```sh
node --test test/session-path.test.mjs
```
