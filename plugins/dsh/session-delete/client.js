/**
 * Client half of the Session delete bundle: a trash hover action after Archive,
 * a matching context-menu item, and a confirmation dialog. The operation itself
 * is the Host's authenticated `/__jackie/session-delete` route.
 */
window.__ModuleLoader__.load({
  id: '@jackie/dsh-session-delete',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useRef, useState, useSyncExternalStore } = React
    const h = React.createElement
    const NS = 'session-delete'
    const ENDPOINT = '/__jackie/session-delete'

    const zh = {
      'actions.delete': '删除会话',
      'dialog.title': '永久删除会话？',
      'dialog.desc': '“{title}”的会话日志将从磁盘删除，无法恢复。',
      'dialog.warning': '运行中的工作会先停止，随后删除该会话及其子代理、侧边对话日志。删除后无法恢复。',
      'dialog.cancel': '取消',
      'dialog.confirm': '永久删除',
      'dialog.deleting': '正在删除…',
      'dialog.done.deleted': '会话已永久删除。',
      'dialog.done.deletedRelated': '会话及其 {count} 个关联会话已永久删除。',
      'dialog.close': '关闭',
      'dialog.retry': '重试',
      'dialog.error.current': '不能删除当前正在查看的会话，或包含它的会话。',
      'dialog.error.unknownCurrent': '无法确定当前会话，已取消删除。',
    }
    const en = {
      'actions.delete': 'Delete session',
      'dialog.title': 'Permanently delete this session?',
      'dialog.desc': 'The session log for “{title}” will be removed from disk. This cannot be undone.',
      'dialog.warning': 'Running work is stopped first, then the session and its subagent and side-chat logs are removed. This cannot be undone.',
      'dialog.cancel': 'Cancel',
      'dialog.confirm': 'Delete permanently',
      'dialog.deleting': 'Deleting…',
      'dialog.done.deleted': 'The session was permanently deleted.',
      'dialog.done.deletedRelated': 'The session and its {count} related session(s) were permanently deleted.',
      'dialog.close': 'Close',
      'dialog.retry': 'Retry',
      'dialog.error.current': 'The session you are viewing, or a session that contains it, cannot be deleted.',
      'dialog.error.unknownCurrent': 'Could not determine the current session, so nothing was deleted.',
    }

    let pending = null
    const pendingListeners = new Set()

    /** @param {{sessionId: string, displayTitle: string} | null} next - pending request. */
    function setPending(next) {
      pending = next
      for (const listener of [...pendingListeners]) listener()
    }

    /** @param {() => void} listener - subscriber. @returns {() => void} unsubscribe. */
    function subscribePending(listener) {
      pendingListeners.add(listener)
      return () => { pendingListeners.delete(listener) }
    }

    /** @returns {{sessionId: string, displayTitle: string} | null} current request. */
    function usePending() {
      return useSyncExternalStore(subscribePending, () => pending)
    }

    /**
     * Find the Session retained by the main view. The Workspace browser marks
     * its current row with the same `mainView` retention source.
     * @param {object} state - Client Session list state.
     * @returns {string | undefined} current main-view Session id.
     */
    function mainSessionId(state) {
      try {
        for (const row of Object.values(state?.byId ?? {})) {
          if ((row?.retainedBy?.mainView ?? 0) > 0) return row.id
        }
      } catch {}
      return undefined
    }

    /**
     * Whether deleting `rootId` would also delete `currentId`. Only subagent
     * and side-conversation children follow their root into permanent deletion.
     * @param {object} state - Client Session list state.
     * @param {string} rootId - Session the delete request targets.
     * @param {string} currentId - Session the user is currently viewing.
     * @returns {boolean} whether the deletion set includes `currentId`.
     */
    function deletionIncludesSession(state, rootId, currentId) {
      if (rootId === currentId) return true
      const seen = new Set([currentId])
      let id = currentId
      for (;;) {
        const row = state?.byId?.[id]
        if (row === undefined || row.parentId === undefined) return false
        if (row.origin !== 'subagent' && row.origin !== 'side') return false
        if (row.parentId === rootId) return true
        if (seen.has(row.parentId)) return false
        seen.add(row.parentId)
        id = row.parentId
      }
    }

    /**
     * Trash glyph used by the row action and the context-menu icon slot.
     * @param {{ size?: number }} props - rendered size.
     * @returns {import('react').ReactElement} svg element.
     */
    function TrashIcon({ size = 14 }) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: false,
      },
      h('path', { d: 'M4 7h16' }),
      h('path', { d: 'M9 7V4h6v3' }),
      h('path', { d: 'M6.5 7l.9 13h9.2l.9-13' }),
      h('path', { d: 'M10 11v6M14 11v6' }))
    }

    /**
     * Hover action after Archive (order 110): request confirmation.
     * @param {object} props - row action props with locale and current session.
     * @returns {import('react').ReactElement | null} the button or nothing.
     */
    function DeleteRowButton({ sessionId, displayTitle, t, currentSessionId, blocked }) {
      if (blocked || currentSessionId === undefined || currentSessionId === sessionId) return null
      return h('button', {
        type: 'button',
        title: t('actions.delete'),
        'aria-label': t('actions.delete'),
        onClick: event => {
          event.stopPropagation()
          setPending({ sessionId, displayTitle })
        },
        style: {
          appearance: 'none', border: 0, background: 'transparent', padding: '0 2px', margin: 0,
          cursor: 'pointer', color: 'var(--dsw-alias-label-secondary, #666)',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 0,
        },
      }, h(TrashIcon, { size: 14 }))
    }

    /** Inline button style shared by the dialog footer. */
    const baseButton = {
      appearance: 'none', border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.16))',
      background: 'transparent', color: 'var(--dsw-alias-label-primary, inherit)',
      borderRadius: 'var(--dsw-radius-sm, 8px)', padding: '6px 14px', cursor: 'pointer',
      font: 'inherit', fontSize: 13,
    }
    const dangerButton = {
      ...baseButton,
      borderColor: 'var(--dsw-alias-state-error-primary, #e5484d)',
      color: 'var(--dsw-alias-state-error-primary, #e5484d)',
    }
    const overlayStyle = {
      position: 'fixed', inset: 0, zIndex: 10000, display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: 16,
      background: 'rgba(0, 0, 0, 0.42)',
    }
    const dialogStyle = {
      width: 'min(460px, 100%)', boxSizing: 'border-box',
      borderRadius: 'var(--dsw-radius-lg, 16px)',
      background: 'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #fff))',
      color: 'var(--dsw-alias-label-primary, #111)',
      border: '1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12))',
      boxShadow: '0 20px 60px rgba(0, 0, 0, 0.3)', padding: 20,
    }

    /**
     * One request's dialog; state resets through the keyed parent.
     * @returns {import('react').ReactElement} dialog element.
     */
    function DeleteDialogForm({ request, t, refreshSessions, onClose, readCurrentSession, isDeletionBlocked }) {
      const [phase, setPhase] = useState('confirm')
      const [message, setMessage] = useState('')
      const [error, setError] = useState('')
      const cancelRef = useRef(null)
      const busy = phase === 'deleting'

      useEffect(() => {
        cancelRef.current?.focus()
      }, [])

      useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape' && !busy) onClose()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [busy, onClose])

      const confirm = useCallback(async () => {
        const current = readCurrentSession()
        if (current === undefined) {
          setError(t('dialog.error.unknownCurrent'))
          return
        }
        if (isDeletionBlocked(request.sessionId)) {
          setError(t('dialog.error.current'))
          return
        }
        setPhase('deleting')
        setError('')
        try {
          const response = await fetch(ENDPOINT, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: request.sessionId, currentSessionId: current }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload?.ok !== true) {
            throw new Error(payload?.error ?? `HTTP ${response.status}`)
          }
          const deleted = Array.isArray(payload.deleted) ? payload.deleted : []
          setPhase('done')
          setMessage(deleted.length > 1
            ? t('dialog.done.deletedRelated', { count: deleted.length - 1 })
            : t('dialog.done.deleted'))
          refreshSessions()
        } catch (reason) {
          refreshSessions()
          setPhase('error')
          setError(reason instanceof Error ? reason.message : String(reason))
        }
      }, [request.sessionId, t, refreshSessions, readCurrentSession, isDeletionBlocked])

      const close = () => { if (!busy) onClose() }
      const title = t('dialog.title')
      const description = t('dialog.desc', { title: request.displayTitle || request.sessionId })
      return h('div', { style: overlayStyle, onClick: close },
        h('div', {
          role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'session-delete-title',
          style: dialogStyle, onClick: event => event.stopPropagation(),
        },
        h('h2', {
          id: 'session-delete-title',
          style: { margin: '0 0 10px', fontSize: 17, lineHeight: 1.35, fontWeight: 600 },
        }, title),
        h('p', { style: { margin: '0 0 8px', fontSize: 13, lineHeight: 1.55, color: 'var(--dsw-alias-label-secondary, #555)' } }, description),
        phase === 'confirm' || phase === 'error' ? h('p', {
          style: { margin: '0 0 14px', fontSize: 12, lineHeight: 1.55, color: 'var(--dsw-alias-label-tertiary, #777)' },
        }, t('dialog.warning')) : null,
        busy ? h('p', { role: 'status', style: { margin: '0 0 14px', fontSize: 13 } }, t('dialog.deleting')) : null,
        phase === 'done' ? h('p', {
          style: { margin: '0 0 14px', fontSize: 13, lineHeight: 1.55, color: 'var(--dsw-alias-state-success-primary, #2f9e44)' },
        }, message) : null,
        phase === 'error' ? h('p', {
          role: 'alert',
          style: { margin: '0 0 14px', fontSize: 13, lineHeight: 1.55, color: 'var(--dsw-alias-state-error-primary, #e5484d)' },
        }, error) : null,
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8 } },
          phase === 'done'
            ? h('button', { type: 'button', style: baseButton, onClick: close }, t('dialog.close'))
            : phase === 'error'
              ? [
                h('button', { key: 'cancel', type: 'button', style: baseButton, ref: cancelRef, onClick: close }, t('dialog.cancel')),
                h('button', { key: 'retry', type: 'button', style: dangerButton, onClick: confirm }, t('dialog.retry')),
              ]
              : [
                h('button', { key: 'cancel', type: 'button', style: baseButton, ref: cancelRef, disabled: busy, onClick: close }, t('dialog.cancel')),
                h('button', { key: 'delete', type: 'button', style: dangerButton, disabled: busy, onClick: confirm }, t('dialog.confirm')),
              ])))
    }

    /**
     * Frame-wide dialog host: renders only while one request is pending.
     * @returns {import('react').ReactElement | null} dialog or nothing.
     */
    function DeleteDialog({ t, refreshSessions, readCurrentSession, isDeletionBlocked }) {
      const request = usePending()
      if (request === null) return null
      return h(DeleteDialogForm, {
        key: request.sessionId,
        request,
        t,
        refreshSessions,
        readCurrentSession,
        isDeletionBlocked,
        onClose: () => { if (pending === request) setPending(null) },
      })
    }

    return {
      inject: ['slots', 'locale', 'contextMenus', 'sessions'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-delete: dictionaries')

        const refreshSessions = () => {
          try {
            ctx.sessions.refresh().catch(() => {})
          } catch {
            // The removed event and the next list read still update the view.
          }
        }

        const getListState = () => ctx.sessions.list.getSnapshot()
        const getCurrentSessionId = () => mainSessionId(getListState())
        const isDeletionBlocked = targetSessionId => {
          const state = getListState()
          const current = mainSessionId(state)
          return current === undefined || deletionIncludesSession(state, targetSessionId, current)
        }
        const subscribeSessions = listener => ctx.sessions.list.subscribe(listener)
        const useSessionList = () => useSyncExternalStore(subscribeSessions, getListState)

        ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.row.action',
          id: 'session-delete',
          order: 110,
          locale: NS,
        }, props => {
          const state = useSessionList()
          const currentSessionId = mainSessionId(state)
          const blocked = currentSessionId === undefined
            || deletionIncludesSession(state, props.sessionId, currentSessionId)
          return h(DeleteRowButton, { ...props, currentSessionId, blocked })
        }))

        ctx.slots.inject('contextMenu.icon', () => ctx.slots.register({
          name: 'contextMenu.icon',
          key: 'session.delete',
        }, TrashIcon))

        ctx.effect(() => ctx.contextMenus.register({
          id: 'session.delete',
          target: 'session',
          order: 650,
          resolve: target => {
            if (isDeletionBlocked(target.sessionId)) return []
            return [{
              id: 'delete',
              label: t('actions.delete'),
              icon: { key: 'session.delete' },
              danger: true,
              separatorBefore: true,
              run: () => setPending({
                sessionId: target.sessionId,
                displayTitle: target.displayTitle,
              }),
            }]
          },
        }), 'session-delete: session menu item')

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'session-delete',
          locale: NS,
        }, props => h(DeleteDialog, {
          ...props,
          refreshSessions,
          readCurrentSession: getCurrentSessionId,
          isDeletionBlocked,
        })))
      },
    }
  },
})
