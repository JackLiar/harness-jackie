/**
 * Browser half of the Windows notifier bundle: selects the Session named by a
 * `#dsh-focus=` fragment after the Session catalog is ready. Renders nothing.
 */
window.__ModuleLoader__.load({
  id: '@jackie/dsh-windows-notifier',
  factory() {
    const PREFIX = 'dsh-focus='

    /** Read the Session id from one focus fragment. */
    function readFocus(hash) {
      const text = String(hash === null || hash === undefined ? '' : hash).replace(/^#/, '')
      if (text === '') return undefined
      for (const part of text.split('&')) {
        if (!part.startsWith(PREFIX)) continue
        const raw = part.slice(PREFIX.length)
        if (raw === '') return undefined
        try {
          return decodeURIComponent(raw)
        } catch {
          return undefined
        }
      }
      return undefined
    }

    return {
      inject: ['uiWorkspace', 'sessions'],
      apply(ctx) {
        let target
        try {
          target = readFocus(window.location.hash)
        } catch (cause) {
          console.warn('windows-notifier: cannot read the focus fragment', cause)
          return
        }
        if (target === undefined) return

        let done = false
        let off
        let retryTimer
        let giveUpTimer
        let reassertTimer
        const stop = () => {
          const wasDone = done
          done = true
          clearTimeout(retryTimer)
          clearTimeout(giveUpTimer)
          clearTimeout(reassertTimer)
          if (wasDone) return
          try {
            if (typeof off === 'function') off()
          } catch {}
        }
        const open = () => {
          try {
            ctx.uiWorkspace.openSession(target)
            return true
          } catch (cause) {
            console.warn('windows-notifier: could not open the session', cause)
            return false
          }
        }
        const clearFocus = () => {
          try {
            window.history.replaceState(null, '', window.location.pathname + window.location.search)
          } catch {}
        }
        const attempt = () => {
          if (done) return
          let state
          try {
            state = ctx.sessions.list.getSnapshot()
          } catch {
            return
          }
          if (state === null || typeof state !== 'object' || state.phase !== 'ready') return
          if (state.byId === null || typeof state.byId !== 'object' || !Object.hasOwn(state.byId, target)) return
          if (!open()) {
            stop()
            return
          }
          clearFocus()
          stop()
          // Startup restores the previously selected Session; re-assert once after it settles.
          reassertTimer = setTimeout(() => {
            try {
              ctx.uiWorkspace.openSession(target)
            } catch {}
          }, 700)
        }
        try {
          off = ctx.sessions.list.subscribe(attempt)
        } catch {}
        attempt()
        retryTimer = setTimeout(attempt, 250)
        giveUpTimer = setTimeout(() => {
          if (done) return
          stop()
          console.warn('windows-notifier: Session %s is not in the catalog; the fragment stays for a reload', target)
        }, 15000)
        // Disabling or reloading the plugin mid-wait drops its retry loop with the plugin.
        try {
          ctx.effect(() => () => stop(), 'windows-notifier: focus cleanup')
        } catch {}
      },
    }
  },
})
