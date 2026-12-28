/**
 * Browser half of the command policy bundle: the row configuration page on the
 * Plugins page, where the user adds, edits, deletes, or restores the rules.
 * Plain module-table bundle: only React is required, no Harness Client package.
 */
window.__ModuleLoader__.load({
  id: '@jackie/dsh-command-policy',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = '@jackie/dsh-command-policy'
    const ACTIONS = ['ask', 'allow', 'deny']
    /** Mirrors REGEX_PREFIX and REGEX_FLAGS in matcher.js. */
    const REGEX_PREFIX = 're:'
    const REGEX_FLAGS = 's'
    /** Mirrors MAX_REASON_LENGTH in matcher.js; the Host also truncates. */
    const REASON_MAX = 500

    const en = {
      summary: '{count} rules · {active} enabled · unmatched commands: {action}',
      summaryStatic: 'Command approval rules',
      intro: 'A matching command follows its rule action: ask, allow, or deny. Patterns match the leading words of a command; * and ? are wildcards. A pattern starting with re: is a regular expression matched against the raw command text. The last matching rule wins. Use the switch to turn a rule off without deleting it.',
      empty: 'No rules. Unmatched commands follow the setting below.',
      add: 'Add rule',
      pattern: 'Pattern',
      patternPlaceholder: 'git commit',
      action: 'Action',
      delete: 'Delete',
      ruleSwitch: 'Enable rule',
      defaultAction: 'Unmatched commands',
      ask: 'Ask',
      allow: 'Allow',
      deny: 'Deny',
      reason: 'Reject reason',
      reasonPlaceholder: 'Why is this refused, and what should the model do instead? (optional)',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      restore: 'Restore defaults',
      confirmRestore: 'Restore defaults?',
      confirmRestoreHint: 'Restoring drops every custom rule and sets unmatched commands to allow. Select it again to confirm.',
      saved: 'Saved.',
      unavailable: 'Configuration is unavailable in this profile.',
      loading: 'Loading configuration…',
      readOnly: 'This profile does not accept configuration writes.',
      invalidPattern: 'Every enabled rule needs a non-empty pattern.',
      invalidRegex: 'Every enabled rule whose pattern starts with re: needs a valid regular expression.',
      saveFailed: 'Not saved. Your edits are kept and the Host values were reloaded; review them and save again.',
      saveError: 'The Host could not be reached; nothing was saved. Try again.',
      hint: 'Only bash and pwsh commands are checked; scripts, aliases, and other tools can bypass this policy. In a subagent or under a "never" approval policy, asking becomes a denial.',
      projectHint: 'Project rules: put .dsh/command-policy.json in the project root. Its enabled rules are appended after the global rules, so they win for the same command.',
      reasonHint: 'A reason on a deny rule is sent to the model with the blocked tool call, so it can change its approach and continue instead of stopping to ask. Leading and trailing whitespace is trimmed and at most 500 characters are kept. Rules without a reason keep the default refusal text.',
      regexHint: 'Patterns starting with re: are regular expressions matched against the raw command text (for example re:git\\s+add\\b.*&&.*git\\s+commit\\b). They are case-sensitive, . matches line breaks, and an unanchored expression matches anywhere in the text; ^ and $ anchor the whole trimmed command, not single lines. Whitespace between re: and the expression is trimmed. sudo, quotes, git -C and nested bash -c are not normalized for regex patterns, so use a plain pattern for those. Other patterns keep matching the leading words of a command.',
    }

    const zh = {
      summary: '{count} 条规则 · {active} 条启用 · 未匹配命令：{action}',
      summaryStatic: '命令审批规则',
      intro: '命中规则后按该规则的动作处理：询问、允许或拒绝。规则按命令开头的词匹配，* 和 ? 是通配符；以 re: 开头的模式是匹配原始命令文本的正则表达式；最后命中的规则生效。用开关可以停用规则而无需删除。',
      empty: '暂无规则，未匹配的命令按下面的默认动作处理。',
      add: '添加规则',
      pattern: '命令模式',
      patternPlaceholder: 'git commit',
      action: '动作',
      delete: '删除',
      ruleSwitch: '启用规则',
      defaultAction: '未匹配的命令',
      ask: '询问',
      allow: '允许',
      deny: '拒绝',
      reason: '拒绝理由',
      reasonPlaceholder: '为什么拒绝，以及希望模型怎么做（可选）',
      save: '保存',
      saving: '保存中…',
      cancel: '取消',
      restore: '恢复默认',
      confirmRestore: '确认恢复默认？',
      confirmRestoreHint: '恢复默认会清空所有自定义规则，并把未匹配命令设为允许。再次点击该按钮确认。',
      saved: '已保存。',
      unavailable: '当前 profile 无法配置该插件。',
      loading: '正在加载配置…',
      readOnly: '当前 profile 不接受配置写入。',
      invalidPattern: '每条启用的规则都需要一个非空的命令模式。',
      invalidRegex: '以 re: 开头的启用规则需要是合法的正则表达式。',
      saveFailed: '未保存。你的编辑已保留，表单已刷新为 Host 的值；请检查后重试。',
      saveError: '无法连接 Host，未保存任何内容。请重试。',
      hint: '只检查 bash 与 pwsh 命令；脚本、别名和其他工具可以绕过本策略。在子代理中或审批策略为「never」时，询问会变成拒绝。',
      projectHint: '项目规则：在项目根目录放置 .dsh/command-policy.json，其中启用的规则会追加在全局规则之后，对同一条命令以后者为准。',
      reasonHint: '拒绝规则填写的理由会随被拦截的工具调用一起发给模型，让它据此换一种做法继续，而不是停下来等你。理由会去掉首尾空白，最多保留 500 个字符。没填理由的规则保持原来的拒绝文本。',
      regexHint: '以 re: 开头的模式按正则表达式匹配原始命令文本（例如 re:git\\s+add\\b.*&&.*git\\s+commit\\b）；其余模式仍按命令开头的词匹配。正则区分大小写、. 可跨行；不加 ^ 或 $ 时在文本任意位置匹配，加了也只锚定整条去掉首尾空白的命令，而不是每一行。re: 与表达式之间的空白会被去掉。sudo、引号、git -C、bash -c 嵌套等在正则模式下不做归一化，这类规则继续用普通模式。',
    }

    const styles = {
      container: { display: 'flex', flexDirection: 'column', gap: '12px', padding: '4px 0' },
      intro: { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', lineHeight: 1.55 },
      list: { display: 'flex', flexDirection: 'column', gap: '8px' },
      row: { display: 'flex', alignItems: 'center', gap: '8px' },
      input: {
        flex: '1 1 auto', minWidth: 0, font: 'inherit', fontSize: '13px', padding: '6px 8px',
        color: 'var(--dsw-alias-label-primary)', backgroundColor: 'var(--dsw-alias-bg-base)',
        border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '6px',
      },
      select: {
        flex: '0 0 auto', font: 'inherit', fontSize: '13px', padding: '6px 8px',
        color: 'var(--dsw-alias-label-primary)', backgroundColor: 'var(--dsw-alias-bg-base)',
        border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '6px',
      },
      defaultRow: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' },
      label: { color: 'var(--dsw-alias-label-primary)', fontSize: '13px' },
      button: {
        font: 'inherit', fontSize: '13px', padding: '6px 12px',
        color: 'var(--dsw-alias-label-primary)', backgroundColor: 'transparent',
        border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '6px',
      },
      primary: {
        font: 'inherit', fontSize: '13px', padding: '6px 14px',
        color: 'var(--dsw-alias-bg-base)', backgroundColor: 'var(--dsw-alias-brand-primary)',
        border: '1px solid var(--dsw-alias-brand-primary)', borderRadius: '6px',
      },
      danger: {
        font: 'inherit', fontSize: '13px', padding: '6px 10px',
        color: 'var(--dsw-alias-state-error-primary)', backgroundColor: 'transparent',
        border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '6px',
      },
      actions: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      error: { margin: 0, color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' },
      warning: { margin: 0, color: 'var(--dsw-alias-state-warn-primary)', fontSize: '12px', lineHeight: 1.5 },
      notice: { margin: 0, color: 'var(--dsw-alias-state-success-primary)', fontSize: '12px' },
      hint: { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', lineHeight: 1.55 },
      styleSheet: [
        '[data-command-policy] button:focus-visible, [data-command-policy] input:focus-visible, [data-command-policy] select:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
        '[data-command-policy] button:not([data-primary]):not(:disabled):hover { background-color: var(--dsw-alias-bg-layer-2); }',
        '[data-command-policy] input:disabled, [data-command-policy] select:disabled, [data-command-policy] button:disabled { opacity: 0.5; cursor: default; }',
      ].join('\n'),
    }
    styles.ruleBlock = { display: 'flex', flexDirection: 'column', gap: '4px' }
    styles.reasonRow = { display: 'flex', flexDirection: 'column', gap: '4px', marginLeft: '44px' }
    styles.reasonLabel = { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' }
    styles.reasonInput = { ...styles.input, resize: 'vertical', minHeight: '52px', lineHeight: 1.5 }

    let ruleId = 0
    const makeRule = (pattern, action, enabled = true, reason = '') => ({
      id: `rule-${++ruleId}`, pattern, action, enabled: enabled !== false,
      reason: typeof reason === 'string' ? reason : '',
    })
    const actionLabel = (t, action) => (action === 'allow' ? t('allow') : action === 'deny' ? t('deny') : t('ask'))
    const isAction = value => ACTIONS.includes(value)

    /** Project one accepted value onto the editable shape with stable row ids. */
    const toDraft = value => {
      const rules = Array.isArray(value?.rules)
        ? value.rules.map(rule => makeRule(
          typeof rule?.pattern === 'string' ? rule.pattern : '',
          isAction(rule?.action) ? rule.action : 'ask',
          rule?.enabled !== false,
          rule?.reason,
        ))
        : []
      return { rules, defaultAction: isAction(value?.defaultAction) ? value.defaultAction : 'allow' }
    }

    /** The wire shape of the rules; a reason is kept only on a deny rule. */
    const toWire = rules => rules.map(rule => {
      const normalized = {
        pattern: rule.pattern.trim(),
        action: rule.action,
        enabled: rule.enabled !== false,
      }
      const reason = rule.action === 'deny' && typeof rule.reason === 'string' ? rule.reason.trim() : ''
      return reason === '' ? normalized : { ...normalized, reason }
    })

    const sameRules = (left, right) => left.length === right.length
      && left.every((rule, index) => rule.pattern === right[index].pattern
        && rule.action === right[index].action
        && rule.enabled === right[index].enabled
        && (rule.reason ?? '') === (right[index].reason ?? ''))

    /** Whether one trimmed wire pattern is usable; mirrors matcher.js for re: rules. */
    const regexPatternValid = pattern => {
      if (!pattern.startsWith(REGEX_PREFIX)) return true
      const source = pattern.slice(REGEX_PREFIX.length).trim()
      if (source === '') return false
      try {
        new RegExp(source, REGEX_FLAGS)
        return true
      } catch {
        return false
      }
    }

    const controlStyle = (base, disabled) => (disabled ? { ...base, opacity: 0.5, cursor: 'default' } : { ...base, cursor: 'pointer' })
    const switchStyle = (checked, disabled) => ({
      boxSizing: 'border-box', position: 'relative', flex: '0 0 auto', width: '36px', height: '20px', padding: '2px',
      border: '0', borderRadius: '999px',
      background: checked ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l3)',
      cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
    })
    const thumbStyle = checked => ({
      display: 'block', width: '16px', height: '16px', borderRadius: '50%',
      background: checked ? 'var(--dsw-alias-label-primary-foreground)' : 'var(--dsw-alias-switch-thumb)',
      transform: checked ? 'translateX(16px)' : 'none', transition: 'transform 120ms ease',
    })

    function RuleRow(props) {
      const { rule, index, disabled, invalid, t, onChange, onRemove } = props
      const enabled = rule.enabled !== false
      return h('div', { style: styles.ruleBlock },
        h('div', { style: styles.row },
          h('button', {
            type: 'button', role: 'switch', 'aria-checked': enabled,
            'aria-label': `${t('ruleSwitch')} ${index + 1}`, title: t('ruleSwitch'), disabled,
            style: switchStyle(enabled, disabled),
            onClick: () => { onChange(index, { ...rule, enabled: !enabled }) },
          }, h('span', { style: thumbStyle(enabled) })),
          h('input', {
            type: 'text', 'aria-label': `${t('pattern')} ${index + 1}`, 'aria-invalid': invalid || undefined,
            value: rule.pattern, placeholder: t('patternPlaceholder'), disabled,
            style: invalid ? { ...styles.input, borderColor: 'var(--dsw-alias-state-error-primary)' } : { ...styles.input, opacity: disabled ? 0.5 : 1 },
            onChange: event => { onChange(index, { ...rule, pattern: event.target.value }) },
          }),
          h('select', {
            'aria-label': `${t('action')} ${index + 1}`, value: rule.action, disabled,
            style: disabled ? { ...styles.select, opacity: 0.5 } : styles.select,
            onChange: event => { onChange(index, { ...rule, action: event.target.value }) },
          }, ACTIONS.map(action => h('option', { key: action, value: action }, actionLabel(t, action)))),
          h('button', {
            type: 'button', 'aria-label': `${t('delete')} ${index + 1}`, disabled,
            style: controlStyle(styles.danger, disabled),
            onClick: () => { onRemove(index) },
          }, t('delete'))),
        rule.action === 'deny' ? h('div', { style: styles.reasonRow },
          h('label', {
            htmlFor: `dsh-command-policy-reason-${index + 1}`,
            style: styles.reasonLabel,
          }, t('reason')),
          h('textarea', {
            id: `dsh-command-policy-reason-${index + 1}`,
            'aria-label': `${t('reason')} ${index + 1}`,
            rows: 2, maxLength: REASON_MAX,
            value: rule.reason, placeholder: t('reasonPlaceholder'), disabled,
            style: disabled ? { ...styles.reasonInput, opacity: 0.5 } : styles.reasonInput,
            onChange: event => { onChange(index, { ...rule, reason: event.target.value }) },
          })) : null)
    }

    function CommandPolicyPage(props) {
      const { t, view, form } = props
      const state = form === undefined ? undefined : form.state
      const accepted = React.useMemo(
        () => toDraft(state === undefined ? undefined : state.value),
        [state === undefined ? undefined : state.value, state === undefined ? undefined : state.revision],
      )
      const [draft, setDraft] = React.useState(undefined)
      const [saving, setSaving] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [confirmReset, setConfirmReset] = React.useState(false)
      const [invalidRows, setInvalidRows] = React.useState([])

      if (view === 'summary') {
        if (form === undefined || state === undefined || state.status !== 'ready') return t('summaryStatic')
        return t('summary', {
          count: accepted.rules.length,
          active: accepted.rules.filter(rule => rule.enabled !== false).length,
          action: actionLabel(t, accepted.defaultAction),
        })
      }
      if (form === undefined || state === undefined) return h('p', { style: styles.hint }, t('loading'))
      if (state.status === 'unavailable') return h('p', { style: styles.hint }, t('unavailable'))
      if (state.status !== 'ready') return h('p', { style: styles.hint }, t('loading'))

      const current = draft === undefined ? accepted : draft
      const disabled = saving || state.writable === false
      const edit = () => {
        setError(null)
        setNotice(null)
        setInvalidRows([])
        setConfirmReset(false)
      }
      const update = (index, next) => {
        edit()
        setDraft({ rules: current.rules.map((rule, position) => (position === index ? next : rule)), defaultAction: current.defaultAction })
      }
      const add = () => {
        edit()
        setDraft({ rules: [...current.rules, makeRule('', 'ask')], defaultAction: current.defaultAction })
      }
      const remove = index => {
        edit()
        setDraft({ rules: current.rules.filter((_, position) => position !== index), defaultAction: current.defaultAction })
      }
      const discard = () => {
        setDraft(undefined)
        setError(null)
        setNotice(null)
        setInvalidRows([])
        setConfirmReset(false)
      }
      const save = async () => {
        if (disabled) return
        const trimmed = toWire(current.rules)
        const emptyRows = trimmed.flatMap((rule, index) => (rule.enabled && rule.pattern === '' ? [index] : []))
        const regexRows = trimmed.flatMap((rule, index) => (
          rule.enabled && rule.pattern !== '' && !regexPatternValid(rule.pattern) ? [index] : []
        ))
        if (emptyRows.length > 0 || regexRows.length > 0) {
          setInvalidRows([...new Set([...emptyRows, ...regexRows])])
          const messages = []
          if (emptyRows.length > 0) messages.push(t('invalidPattern'))
          if (regexRows.length > 0) messages.push(t('invalidRegex'))
          setError(messages.join(' '))
          return
        }
        const operations = []
        if (!sameRules(trimmed, toWire(accepted.rules))) operations.push({ op: 'set', path: ['rules'], value: trimmed })
        if (current.defaultAction !== accepted.defaultAction) {
          operations.push({ op: 'set', path: ['defaultAction'], value: current.defaultAction })
        }
        setInvalidRows([])
        if (operations.length === 0) {
          discard()
          return
        }
        setSaving(true)
        setError(null)
        setNotice(null)
        try {
          const acceptedWrite = await form.mutate(operations, state.revision)
          if (acceptedWrite) {
            setDraft(undefined)
            setNotice(t('saved'))
          } else {
            setError(t('saveFailed'))
          }
        } catch (cause) {
          console.warn('command-policy: save failed', cause)
          setError(t('saveError'))
        } finally {
          setSaving(false)
        }
      }
      const restore = async () => {
        if (disabled) return
        if (!confirmReset) {
          setConfirmReset(true)
          return
        }
        setConfirmReset(false)
        setSaving(true)
        setError(null)
        setNotice(null)
        try {
          const acceptedWrite = await form.mutate([
            { op: 'unset', path: ['rules'] },
            { op: 'unset', path: ['defaultAction'] },
          ], state.revision)
          if (acceptedWrite) {
            setDraft(undefined)
            setNotice(t('saved'))
          } else {
            setError(t('saveFailed'))
          }
        } catch (cause) {
          console.warn('command-policy: restore failed', cause)
          setError(t('saveError'))
        } finally {
          setSaving(false)
        }
      }

      return h('div', { style: styles.container, 'data-command-policy': '' },
        h('style', null, styles.styleSheet),
        h('p', { style: styles.intro }, t('intro')),
        h('div', { style: styles.list }, current.rules.length === 0
          ? h('p', { style: styles.hint }, t('empty'))
          : current.rules.map((rule, index) => h(RuleRow, {
            key: rule.id, rule, index, disabled, invalid: invalidRows.includes(index), t, onChange: update, onRemove: remove,
          }))),
        h('div', { style: styles.actions },
          h('button', { type: 'button', disabled, style: controlStyle(styles.button, disabled), onClick: add }, t('add'))),
        h('div', { style: styles.defaultRow },
          h('label', { style: styles.label, htmlFor: 'dsh-command-policy-default' }, t('defaultAction')),
          h('select', {
            id: 'dsh-command-policy-default', value: current.defaultAction, disabled,
            style: disabled ? { ...styles.select, opacity: 0.5 } : styles.select,
            onChange: event => {
              edit()
              setDraft({ rules: current.rules, defaultAction: event.target.value })
            },
          }, ACTIONS.map(action => h('option', { key: action, value: action }, actionLabel(t, action))))),
        error === null ? null : h('p', { style: styles.error, role: 'alert' }, error),
        notice === null ? null : h('p', { style: styles.notice, role: 'status', 'aria-live': 'polite' }, notice),
        h('div', { style: styles.actions },
          h('button', {
            type: 'button', disabled, 'data-primary': '', style: controlStyle(styles.primary, disabled),
            'aria-busy': saving, onClick: save,
          }, saving ? t('saving') : t('save')),
          h('button', { type: 'button', disabled, style: controlStyle(styles.button, disabled), onClick: discard }, t('cancel')),
          h('button', { type: 'button', disabled, style: controlStyle(styles.button, disabled), onClick: restore },
            confirmReset ? t('confirmRestore') : t('restore'))),
        confirmReset ? h('p', { style: styles.warning }, t('confirmRestoreHint')) : null,
        state.writable === false ? h('p', { style: styles.hint }, t('readOnly')) : null,
        h('p', { style: styles.hint }, t('regexHint')),
        h('p', { style: styles.hint }, t('reasonHint')),
        h('p', { style: styles.hint }, t('hint')),
        h('p', { style: styles.hint }, t('projectHint')))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'command-policy: dictionaries')
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: '@jackie/dsh-command-policy#command-policy',
          locale: NS,
        }, CommandPolicyPage))
      },
    }
  },
})
