/**
 * Pure command-policy matching: split a shell command into analyzable segments,
 * strip wrappers and git global options, and evaluate an ordered rule table.
 *
 * The module imports nothing, so it can be unit-tested outside the Harness
 * loader and reused by the Host plugin's guard and pre-execute listener.
 * @module @jackie/dsh-command-policy/matcher
 */

/** The three rule actions, in the order the Settings page offers them. */
export const ACTIONS = ['ask', 'allow', 'deny']

/** Prefix marking a rule pattern that is a regular expression over the raw command. */
export const REGEX_PREFIX = 're:'

/** Flags every regex rule is compiled with: dotAll, case-sensitive, stateless. */
export const REGEX_FLAGS = 's'

/** Longest user-written refusal reason kept on a rule; longer text is truncated. */
export const MAX_REASON_LENGTH = 500

/** Shells whose `-c` argument is another command this policy analyzes. */
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh'])

/** Options of `sudo` that consume the following argument. */
const SUDO_VALUE_OPTIONS = new Set([
  '-u', '--user', '-g', '--group', '-C', '--chdir', '-h', '--host', '-p', '--prompt',
  '-r', '--role', '-t', '--type', '-U', '--other-user', '-T', '--command-timeout',
])

/** Options of `env` that consume the following argument. */
const ENV_VALUE_OPTIONS = new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string'])

/** Options of `xargs` that consume the following argument. */
const XARGS_VALUE_OPTIONS = new Set(['-a', '-d', '-E', '-I', '-L', '-n', '-P', '-s'])

/** Options of `nice` that consume the following argument. */
const NICE_VALUE_OPTIONS = new Set(['-n', '--adjustment'])

/** Options of `exec` that consume the following argument. */
const EXEC_VALUE_OPTIONS = new Set(['-a'])

/** Options of `time` that consume the following argument. */
const TIME_VALUE_OPTIONS = new Set(['-f', '--format', '-o', '--output'])

/** git global options that consume the following argument. */
const GIT_VALUE_OPTIONS = new Set([
  '-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env',
])

/** Shell reserved words removed before matching, so `then git push` reads as `git push`. */
const RESERVED = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}', 'fi', 'done'])

/** A leading redirection operator that takes a separate target word. */
const REDIRECTION_OPERATOR = /^[0-9]*(?:>>?|<<?|&>>?|>\|)$/

/** A leading redirection token, including forms whose target is attached. */
const REDIRECTION = /^[0-9]*(?:>>?|<<?|&>>?|>\|)/

/** The final path segment of an executable word. */
function basename(word) {
  const slash = Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\'))
  return slash === -1 ? word : word.slice(slash + 1)
}

/**
 * Read a balanced parenthesized region, quote-aware, starting after `$(`.
 * @param command - the whole command text.
 * @param start - index just after the opening `$(`.
 * @returns the inner text and the index after the closing `)`.
 */
function readParen(command, start) {
  let index = start
  let parentheses = 1
  let quote = null
  let inner = ''
  while (index < command.length) {
    const char = command[index]
    if (quote !== null) {
      if (char === '\\' && quote === '"' && index + 1 < command.length) {
        inner += char + command[index + 1]
        index += 2
        continue
      }
      if (char === quote) quote = null
      inner += char
      index += 1
      continue
    }
    if (char === "'" || char === '"') {
      quote = char
      inner += char
      index += 1
      continue
    }
    if (char === '\\' && index + 1 < command.length) {
      inner += char + command[index + 1]
      index += 2
      continue
    }
    if (char === '(') parentheses += 1
    if (char === ')') {
      parentheses -= 1
      if (parentheses === 0) break
    }
    inner += char
    index += 1
  }
  return { inner, end: index + 1 }
}

/**
 * Read a backtick command substitution region.
 * @param command - the whole command text.
 * @param start - index just after the opening backtick.
 * @returns the inner text and the index after the closing backtick.
 */
function readBacktick(command, start) {
  let index = start
  let inner = ''
  while (index < command.length) {
    const char = command[index]
    if (char === '\\' && index + 1 < command.length) {
      inner += command[index + 1]
      index += 2
      continue
    }
    if (char === '`') return { inner, end: index + 1 }
    inner += char
    index += 1
  }
  return { inner, end: index + 1 }
}

/**
 * Split a command into top-level token segments plus nested command
 * substitutions (`$(...)` and backticks), respecting single and double quotes.
 * @param command - raw shell command text.
 * @returns token segments and the raw nested commands.
 */
export function scanCommand(command) {
  const segments = []
  const nested = []
  let tokens = []
  let token = ''
  let pending = false
  const endToken = () => {
    if (pending) {
      tokens.push(token)
      token = ''
      pending = false
    }
  }
  const endSegment = () => {
    endToken()
    if (tokens.length > 0) {
      segments.push(tokens)
      tokens = []
    }
  }
  let index = 0
  while (index < command.length) {
    const char = command[index]
    if (char === "'") {
      const close = command.indexOf("'", index + 1)
      const end = close === -1 ? command.length : close
      token += command.slice(index + 1, end)
      pending = true
      index = end + 1
      continue
    }
    if (char === '"') {
      index += 1
      while (index < command.length && command[index] !== '"') {
        if (command[index] === '\\' && index + 1 < command.length && '"\\$`\n'.includes(command[index + 1])) {
          token += command[index + 1]
          pending = true
          index += 2
          continue
        }
        if (command[index] === '$' && command[index + 1] === '(') {
          const { inner, end } = readParen(command, index + 2)
          nested.push(inner)
          token += '?'
          pending = true
          index = end
          continue
        }
        if (command[index] === '`') {
          const { inner, end } = readBacktick(command, index + 1)
          nested.push(inner)
          token += '?'
          pending = true
          index = end
          continue
        }
        token += command[index]
        pending = true
        index += 1
      }
      index += 1
      continue
    }
    if (char === '\\' && index + 1 < command.length) {
      token += command[index + 1]
      pending = true
      index += 2
      continue
    }
    if (char === '`') {
      const { inner, end } = readBacktick(command, index + 1)
      nested.push(inner)
      token += '?'
      pending = true
      index = end
      continue
    }
    if (char === '$' && command[index + 1] === '(') {
      const { inner, end } = readParen(command, index + 2)
      nested.push(inner)
      token += '?'
      pending = true
      index = end
      continue
    }
    if (char === '(' || char === ')') {
      endSegment()
      index += 1
      continue
    }
    if (char === ';') {
      index += command[index + 1] === ';' ? 2 : 1
      endSegment()
      continue
    }
    if (char === '&') {
      if (command[index + 1] === '>') {
        token += '&>'
        pending = true
        index += 2
        continue
      }
      if (token.endsWith('>') || token.endsWith('<')) {
        token += '&'
        index += 1
        continue
      }
      index += command[index + 1] === '&' ? 2 : 1
      endSegment()
      continue
    }
    if (char === '|') {
      index += command[index + 1] === '|' ? 2 : 1
      endSegment()
      continue
    }
    if (char === '\n' || char === '\r') {
      endSegment()
      index += 1
      continue
    }
    if (char === ' ' || char === '\t') {
      endToken()
      index += 1
      continue
    }
    token += char
    pending = true
    index += 1
  }
  endSegment()
  return { segments, nested }
}

/**
 * Drop leading wrapper flags, stopping at the first command word.
 * @param tokens - arguments after the wrapper word.
 * @param valueOptions - flags of this wrapper that consume the next argument.
 * @returns the remaining tokens.
 */
function skipFlags(tokens, valueOptions) {
  let index = 0
  while (index < tokens.length) {
    const word = tokens[index]
    if (word === '--') return tokens.slice(index + 1)
    if (word.startsWith('-') && word !== '-') {
      const flag = word.includes('=') ? word.slice(0, word.indexOf('=')) : word
      index += valueOptions.has(flag) && !word.includes('=') ? 2 : 1
      continue
    }
    break
  }
  return tokens.slice(index)
}

/**
 * Skip `timeout`'s flags and duration.
 * @param tokens - arguments after `timeout`.
 * @returns the remaining tokens.
 */
function skipTimeout(tokens) {
  let index = 0
  while (index < tokens.length && tokens[index].startsWith('-') && tokens[index] !== '-') {
    index += ['-k', '--kill-after', '-s', '--signal'].includes(tokens[index]) ? 2 : 1
  }
  return tokens.slice(index + 1)
}

/**
 * Drop leading redirections such as `> /dev/null` before a command word.
 * @param tokens - one segment's tokens.
 * @returns the remaining tokens.
 */
function stripRedirections(tokens) {
  let list = tokens
  while (list.length > 0 && REDIRECTION.test(list[0])) {
    const word = list[0]
    list = list.slice(1)
    if (REDIRECTION_OPERATOR.test(word) && list.length > 0 && !REDIRECTION.test(list[0])) list = list.slice(1)
  }
  return list
}

/**
 * Remove assignments, redirections, reserved words, and wrappers until the
 * effective command word leads the list.
 * @param tokens - one segment's tokens.
 * @returns the effective command tokens.
 */
export function stripWrappers(tokens) {
  let list = tokens.slice()
  for (;;) {
    list = stripRedirections(list)
    while (list.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(list[0])) list = list.slice(1)
    if (list.length === 0) return []
    const head = basename(list[0])
    if (RESERVED.has(head)) {
      list = list.slice(1)
      continue
    }
    if (head === 'sudo') {
      list = skipFlags(list.slice(1), SUDO_VALUE_OPTIONS)
      continue
    }
    if (head === 'env') {
      list = skipFlags(list.slice(1), ENV_VALUE_OPTIONS)
      continue
    }
    if (head === 'xargs') {
      list = skipFlags(list.slice(1), XARGS_VALUE_OPTIONS)
      continue
    }
    if (head === 'timeout') {
      list = skipTimeout(list.slice(1))
      continue
    }
    if (head === 'time') {
      list = skipFlags(list.slice(1), TIME_VALUE_OPTIONS)
      continue
    }
    if (head === 'nice') {
      list = skipFlags(list.slice(1), NICE_VALUE_OPTIONS)
      continue
    }
    if (head === 'exec') {
      list = skipFlags(list.slice(1), EXEC_VALUE_OPTIONS)
      continue
    }
    if (head === 'command' || head === 'builtin' || head === 'nohup') {
      list = skipFlags(list.slice(1), new Set())
      continue
    }
    return list
  }
}

/**
 * The command argument of a shell `-c`/`--command` invocation, when present.
 * @param tokens - effective command tokens beginning with the shell word.
 * @returns the command text, or undefined when the shell runs a script file.
 */
export function shellCommandArgument(tokens) {
  for (let index = 1; index < tokens.length; index += 1) {
    const word = tokens[index]
    if (word === '--') return undefined
    if (word === '--command') return tokens[index + 1]
    if (word === '-o' || word === '+o' || word === '-O' || word === '+O') {
      index += 1
      continue
    }
    if (/^[-+][A-Za-z]+$/.test(word)) {
      if (word.includes('c')) return tokens[index + 1]
      continue
    }
    if (word.startsWith('--')) continue
    return undefined
  }
  return undefined
}

/**
 * The git subcommand, skipping global options that precede it.
 * @param tokens - effective command tokens beginning with `git`.
 * @returns the subcommand word, when one exists.
 */
export function gitSubcommand(tokens) {
  let index = 1
  while (index < tokens.length) {
    const word = tokens[index]
    if (word === '--') {
      index += 1
      break
    }
    if (word.startsWith('-') && word !== '-') {
      const flag = word.includes('=') ? word.slice(0, word.indexOf('=')) : word
      index += GIT_VALUE_OPTIONS.has(flag) && !word.includes('=') ? 2 : 1
      continue
    }
    break
  }
  return tokens[index]
}

/**
 * Bodies handed to `env -S`/`--split-string`, which the wrapper parser would
 * otherwise consume as a plain argument.
 * @param tokens - one segment's raw tokens.
 * @returns raw command strings to analyze recursively.
 */
export function splitStringBodies(tokens) {
  const bodies = []
  if (tokens.length === 0 || basename(tokens[0]) !== 'env') return bodies
  for (let index = 1; index < tokens.length; index += 1) {
    const word = tokens[index]
    if (word === '-S' || word === '--split-string') {
      if (tokens[index + 1] !== undefined) bodies.push(tokens[index + 1])
      index += 1
      continue
    }
    if (word.startsWith('-S=')) bodies.push(word.slice(3))
    else if (word.startsWith('--split-string=')) bodies.push(word.slice('--split-string='.length))
    if (word === '--') break
  }
  return bodies
}

/**
 * Collect every candidate token list a command may execute.
 * @param command - raw command text.
 * @param depth - remaining nested-command depth.
 * @param candidates - accumulator.
 */
function collectCandidates(command, depth, candidates) {
  const { segments, nested } = scanCommand(command)
  for (const tokens of segments) {
    if (depth > 1) {
      for (const body of splitStringBodies(tokens)) collectCandidates(body, depth - 1, candidates)
    }
    const list = stripWrappers(tokens)
    if (list.length === 0) continue
    const head = basename(list[0])
    const normalized = [head, ...list.slice(1)]
    candidates.push(normalized)
    if (SHELLS.has(head)) {
      const inner = shellCommandArgument(normalized)
      if (inner !== undefined && depth > 1) collectCandidates(inner, depth - 1, candidates)
    }
    if (head === 'eval' && normalized.length > 1 && depth > 1) {
      collectCandidates(normalized.slice(1).join(' '), depth - 1, candidates)
    }
    if (head === 'git') {
      const subcommand = gitSubcommand(normalized)
      if (subcommand !== undefined) candidates.push(['git', subcommand])
    }
  }
  if (depth > 1) {
    for (const inner of nested) collectCandidates(inner, depth - 1, candidates)
  }
}

/**
 * Analyze a raw command into every candidate token list the policy matches on.
 * @param command - raw command text.
 * @param depth - maximum nested-command depth; defaults to 3.
 * @returns candidate token lists.
 */
export function analyzeCommand(command, depth = 3) {
  const candidates = []
  collectCandidates(command, Math.max(1, depth), candidates)
  return candidates
}

/** Translate one pattern token's `*`/`?` wildcards into an anchored RegExp. */
function tokenRegExp(token) {
  let source = ''
  for (const char of token) {
    if (char === '*') source += '.*'
    else if (char === '?') source += '.'
    else source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${source}$`)
}

/**
 * Normalize a user-written refusal reason: trim it, treat a blank or
 * non-string value as absent, and bound the length kept for the prompt.
 * @param value - raw `reason` field from a rule.
 * @returns the normalized reason, or undefined when the rule has none.
 */
export function normalizeReason(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  if (trimmed.length <= MAX_REASON_LENGTH) return trimmed
  return `${trimmed.slice(0, MAX_REASON_LENGTH - 1)}…`
}

/**
 * Compile one rule pattern into its matcher. A `re:` pattern is a regular
 * expression tested against the raw command text; any other pattern is a
 * prefix of command tokens with `*` and `?` inside each token.
 * @param raw - `rule.pattern` as configured.
 * @returns the normalized pattern and its matcher, or undefined when unusable.
 */
function compilePattern(raw) {
  if (typeof raw !== 'string') return undefined
  const pattern = raw.trim()
  if (pattern === '') return undefined
  if (pattern.startsWith(REGEX_PREFIX)) {
    const source = pattern.slice(REGEX_PREFIX.length).trim()
    if (source === '') return undefined
    try {
      return { pattern, regex: new RegExp(source, REGEX_FLAGS) }
    } catch {
      return undefined
    }
  }
  // Candidate tokens never carry shell quotes or backslashes, so a pattern
  // pasted from a shell command drops them here instead of never matching.
  const cleaned = pattern.replace(/["'`\\]/g, '').trim()
  if (cleaned === '') return undefined
  return { pattern: cleaned, tokens: cleaned.split(/\s+/).map(tokenRegExp) }
}

/**
 * Drop rules a hand-edited configuration made unusable, keeping declaration order.
 * @param rules - raw rule entries.
 * @param onInvalid - optional callback receiving each rejected entry.
 * @returns compiled rules.
 */
export function compileRules(rules, onInvalid) {
  const compiled = []
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (rule === null || typeof rule !== 'object') {
      onInvalid?.(rule)
      continue
    }
    // A disabled rule stays in the configuration but never takes part in matching.
    if (rule.enabled === false) continue
    const action = rule.action
    const matcher = compilePattern(rule.pattern)
    if (matcher === undefined || !ACTIONS.includes(action)) {
      onInvalid?.(rule)
      continue
    }
    const reason = normalizeReason(rule.reason)
    compiled.push({
      ...matcher,
      action,
      ...(reason === undefined ? {} : { reason }),
    })
  }
  return compiled
}

/** Whether a candidate's leading tokens match a compiled pattern. */
function matches(candidate, patternTokens) {
  if (candidate.length < patternTokens.length) return false
  return patternTokens.every((expression, index) => expression.test(candidate[index]))
}

/**
 * Evaluate the effective action for one raw command; the last matching rule wins.
 * @param compiled - compiled rules from {@link compileRules}.
 * @param defaultAction - action for commands no rule matches.
 * @param command - raw command text.
 * @param depth - maximum nested-command depth.
 * @returns the effective action, the matched rule pattern, its optional source,
 *   and the matched rule's optional refusal reason.
 */
export function evaluate(compiled, defaultAction, command, depth = 3) {
  const candidates = analyzeCommand(command, depth)
  let matched
  for (const rule of compiled) {
    if (rule.regex !== undefined) {
      if (rule.regex.test(command)) matched = rule
    } else if (candidates.some(candidate => matches(candidate, rule.tokens))) {
      matched = rule
    }
  }
  if (matched !== undefined) {
    return {
      action: matched.action,
      pattern: matched.pattern,
      source: matched.source,
      ...(matched.reason === undefined ? {} : { reason: matched.reason }),
    }
  }
  return { action: ACTIONS.includes(defaultAction) ? defaultAction : 'ask', pattern: undefined }
}
