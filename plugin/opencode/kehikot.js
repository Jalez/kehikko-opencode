// Kehikot's plugin for one OpenCode session.
//
// The OpenCode module copies this file into the session's own configuration folder
// (`<kit>/plugins/kehikot.js`, a 0700 folder in this user's temporary directory that the session
// is started with as OPENCODE_CONFIG_DIR) and removes it with the session. It is never installed
// anywhere OpenCode reads for other sessions.
//
// What it does, and it is the whole list:
//
//   - It says what the session is doing, one word at a time, to the module's own server on this
//     computer (POST /api/state): working, waiting for an answer on screen, finished, a subagent
//     started or finished, the tokens of the last answer, a usage limit OpenCode
//     names. It hears OpenCode's own bus (`event`) and two hooks (`chat.message`, `tool.execute.after`). Only explicit decision commands
//     go to /api/context. Other exceptions are subagent titles and guarded tool arguments.
//   - At each prompt of a top-level session it asks the module what the session is to be told —
//     its place and the modules on its kehikko, the protocol's `sessionNotes`, in full at the first
//     prompt and after a compaction, only what changed after that (POST /api/context) — and adds
//     the answer to the prompt as a synthetic text part, which the model reads and the TUI does
//     not show as typed. After each tool call of the session itself (not a subagent's) it asks again
//     (event PostToolUse, Jalez/kehikko#558) and appends any news to the tool's output: a message or
//     notice that came during the turn reaches it then, not at its next prompt.
//   - Before each call of a tool the module names (`../kehikot/tools.json`: the tools the protocol's
//     table holds — the shell tool `bash` and the file tools `edit`, `write`, `multiedit`, `patch` at
//     protocol 2.80.0 — each with the keys of its args the guards read), the session's own or a
//     subagent's, it asks the module whether a module placed on the session's kehikko guards it (POST
//     /api/guard, protocol 2.61.0): the tool, those args and the session's folder go in the body, to
//     this computer only, and the module keeps none of it. Without that file it asks about `bash`
//     only. A rewrite replaces the command (OpenCode runs, and asks permission for, the args the hook
//     leaves); a refusal throws, which OpenCode makes the tool's error. The module's words for the
//     agent go with either: as the error, or before the output of the command that ran instead.
//     Kehikot restarting is not a reason to skip the guards: while nothing answers (no connection, or
//     the host saying the module is not up: 502, 503, 504) it asks again every second for up to 20
//     seconds (KEHIKOT_GUARD_WAIT, for a test), and only then lets the command run as written, telling
//     the agent before its output that it ran unguarded and, when a work queue is provided, how to hand
//     it heavy work (the module's line, `../kehikot/unguarded`). While
//     Kehikot stays away (`../kehikot/away`, five minutes) later commands ask once and do not wait.
//     Any other answer that is not a guard's: the command runs as written.
//     A command that may POST (`gh` writing a pull request, issue, release, comment or review, a `gh api` write,
//     `git push`) is the other way round: the module checks its text for the names of the person's other projects,
//     and it runs only on an answer that says so. On anything else it is refused, KEHIKOT_DIRECT or not.
//   - Where it asks this module, in order: Kehikot's stable address for it (`../kehikot/stable`, the
//     host's `/m/<this module>`, which follows the module to whatever port it bound after a restart),
//     what its registration names now, and the origin it served on when the session started.
//   - At the first prompt of a subagent (a child session, the task tool's) it asks what a subagent is
//     told (`subagentNotes`: the place, the modules on its kehikko, the guards there) and adds it to
//     that prompt the same way: a subagent starts with only its brief.
//   - It gives the session one tool, `kehikot_here`, which assigns THIS conversation to the
//     kehikko on screen in Kehikot (POST /api/here), when the person types /kehikot-here.
//   - Once at start, it says whether the conversation it was opened on is at its prompt (`Ready`),
//     from OpenCode's own status list: OpenCode says nothing of an idle session before its first turn.
//   - Once, when the module asks (KEHIKOT_OPENCODE_SAY), it sends the module's one fixed sentence to
//     a conversation a restart cut off mid-turn.
//   - Only in a conversation Kehikot started for a space, and only as the person chose for those
//     ("Permission mode for runs that spaces start", `../kehikot/space-run.json`, which nothing else
//     writes): it answers "once" to OpenCode's permission question about an EDIT, through OpenCode's
//     own reply (`POST /session/:id/permissions/:id`). Never a shell command: every one still asks and
//     is said to the module (the Inbox). Everything else stays the person's question too. A `deny`
//     of the person's never reaches it: OpenCode refuses those itself.
//
// The run's secret travels in the environment (KEHIKOT_TELL_SECRET), the place token in a 0600
// file beside this one (`../kehikot/token`). Neither is ever on a command line or in a URL. It
// speaks only to 127.0.0.1, gives up after a few seconds (a shell command's guard: 20, while Kehikot
// restarts; OpenCode puts no time limit on a plugin hook, `Plugin.trigger` at v1.19.5), and never
// fails the session: every error is nothing.

import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SESSION = /^ses_[0-9A-Za-z]{10,64}$/
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/
const SECRET = /^[0-9a-f]{16,128}$/
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{1,5}$/
/** Kehikot's stable address for a module: the host's origin and `/m/<module id>`. */
const STABLE = /^http:\/\/127\.0\.0\.1:\d{1,5}\/m\/[A-Za-z0-9._-]{1,128}$/

/** How long a command waits for Kehikot to come back, in seconds, and how long "away" holds after a wait that ran out. */
const GUARD_WAIT = 20
const AWAY_MS = 5 * 60_000
/** The reasons OpenCode names for a usage limit (`SessionRetry` at 1.19.5), and more than its own back-off ever waits (40 s). */
const LIMITS = new Set(['free_tier_limit', 'account_rate_limit'])
const BACK_OFF_MS = 60_000
/** A status that says the module is not up behind whoever answered (the host's proxy while it restarts, or the module before it knows its guards). */
const NOT_UP = new Set([502, 503, 504])

/** What the agent is told when a command that may post could not be checked: the words of the kit's UNCHECKED_SAID. */
const UNCHECKED =
  "Kehikot did not answer, so this was not posted: it could not be checked for the names of the person's other projects. Kehikot may be restarting; try again in a minute. Everything that posts nothing still runs."

/** Whether the words stand in the text in this order. Word by word, so that a long text that has only some of them costs one pass. */
const inOrder = (text, ...words) => {
  let rest = text
  for (const word of words) {
    const found = word.exec(rest)
    if (!found) return false
    rest = rest.slice(found.index + found[0].length)
  }
  return true
}
const GH = /(?<!\w)gh(?!\w)/

/** Whether a command may post: wide, since the module looks closer. */
const mayPost = (command) =>
  inOrder(command, /(?<!\w)git(?!\w)/, /(?<!\w)push(?!\w)/) ||
  inOrder(command, GH, /(?<!\w)(?:pr|issue|release)(?!\w)/, /(?<!\w)(?:create|new|edit|comment|review|close|merge|reopen)(?!\w)/) ||
  inOrder(command, GH, /(?<!\w)api(?!\w)/, /-(?:X|f|F|-method|-field|-raw-field|-input)|mutation(?!\w)/)

/**
 * What the agent is told before the output of a command that ran without its guards because nobody
 * answered, when the module left no line of its own beside the token (`../kehikot/unguarded`, which
 * says how to hand heavy work to the work queue Kehikot names, in that queue's words).
 */
const UNGUARDED = 'Kehikot did not answer (it may be restarting), so this command ran without the guards of the modules on your kehikko.'

/** The module's words for a subagent the research rule calls one (research.ts): OpenCode's built-in read-only agent. */
const AGENT = /\(@([A-Za-z0-9:._-]{1,64}) subagent\)\s*$/

/** The tools asked about without the module's list, and the args each sends: a module before protocol 2.80.0 held the shell only. */
const SHELL_ONLY = { bash: ['command', 'workdir'] }

/** The module's list of tools to ask about (`tools.json`): tool name → the keys of its args to send. Anything malformed is the shell only. */
const toolsOf = (text) => {
  try {
    const said = JSON.parse(text)
    if (!said || typeof said !== 'object' || Array.isArray(said)) return SHELL_ONLY
    const out = {}
    for (const [tool, keys] of Object.entries(said)) {
      if (Array.isArray(keys) && keys.every((key) => typeof key === 'string')) out[tool] = keys
    }
    return Object.keys(out).length ? out : SHELL_ONLY
  } catch {
    return SHELL_ONLY
  }
}

/** The only kind of permission question this plugin ever answers, whatever a file says: an edit. Never a shell command. */
const ANSWERABLE = new Set(['edit'])

/**
 * What a run Kehikot started for a space may have answered without asking (`space-run.json`, the module's
 * `spaceRunRule`): the kinds of question answered "once", and only those of them that are `ANSWERABLE`. Null —
 * every question is the person's — without the file, with anything in it malformed, or with nothing answerable.
 */
const spaceRunOf = (text) => {
  if (!text) return null
  try {
    const said = JSON.parse(text)
    if (!said || !Array.isArray(said.approve) || !said.approve.every((one) => typeof one === 'string')) return null
    const approve = new Set(said.approve.filter((one) => ANSWERABLE.has(one)))
    return approve.size ? { approve } : null
  } catch {
    return null
  }
}

const read = (file) => {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

export const KehikotPlugin = async (input, options = {}) => {
  const env = options.env ?? process.env
  const kit = options.kit ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'kehikot')
  const send = options.fetch ?? fetch
  const port = /^\d{1,5}$/.test(env.KEHIKOT_TELL_PORT ?? '') ? env.KEHIKOT_TELL_PORT : null
  const secret = SECRET.test(env.KEHIKOT_TELL_SECRET ?? '') ? env.KEHIKOT_TELL_SECRET : null
  const run = SESSION.test(env.KEHIKOT_TELL_SESSION ?? '') ? env.KEHIKOT_TELL_SESSION : null
  /* Kehikot's launch key (protocol 2.148.0), which the module's doors ask of every write: in this session's
     environment when Kehikot started it, checked for its spelling, sent beside the ticket on every call below. */
  const launch = /^[A-Za-z0-9_-]{43,128}$/.test(env.KEHIKOT_LAUNCH_SECRET ?? '') ? { authorization: `Bearer ${env.KEHIKOT_LAUNCH_SECRET}` } : {}
  const token = TOKEN.test(read(join(kit, 'token'))) ? read(join(kit, 'token')) : null
  const origin = LOOPBACK.test(read(join(kit, 'origin'))) ? read(join(kit, 'origin')) : port ? `http://127.0.0.1:${port}` : null
  const registration = read(join(kit, 'registration'))
  const stable = STABLE.test(read(join(kit, 'stable'))) ? read(join(kit, 'stable')) : null
  const wait = /^\d{1,4}$/.test(env.KEHIKOT_GUARD_WAIT ?? '') ? Number(env.KEHIKOT_GUARD_WAIT) : GUARD_WAIT
  const every = options.guardEvery ?? 1000
  /** The tools the guards are asked about, and the keys of their args sent (protocol 2.80.0). */
  const guardedTools = toolsOf(read(join(kit, 'tools.json')))
  /** The session's folder, against which the module reads a relative path. */
  const folder = typeof input?.directory === 'string' && input.directory.startsWith('/') ? input.directory : null
  const tools = env.KEHIKOT_OPENCODE_TOOLS === '1'
  /** Only for a run Kehikot started for a space: the questions answered for it (`spaceRunOf`). */
  const spaceRun = spaceRunOf(read(join(kit, 'space-run.json')))

  /** Top-level sessions told their full notes in this process; a compaction takes one off. */
  const started = new Set()
  /** Child sessions (the task tool's), by id: their parent and what they were asked. */
  const children = new Map()
  /** What each session was last said to be doing, so that one change is one word. */
  const last = new Map()
  /** The context window of the model each session last asked, and where it compacts, from `chat.params`. */
  const windows = new Map()
  /** The answers whose tokens were said. */
  const counted = new Set()
  /** Child sessions told what a subagent is told. */
  const briefed = new Set()
  /** What a guard said about a command it rewrote, by the tool call's id, for the command's output. */
  const guarded = new Map()
  const direct = (env.KEHIKOT_DIRECT ?? '') !== '' && env.KEHIKOT_DIRECT !== '0'

  /** One word to the module's own server. Two seconds at most; nothing back. */
  const tell = async (event, more = {}) => {
    if (!port || !secret || !run) return
    const query = new URLSearchParams({ event, session: run })
    for (const [key, value] of Object.entries(more)) if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
    try {
      await send(`http://127.0.0.1:${port}/api/state?${query}`, { method: 'POST', headers: { 'x-module-ticket': secret, ...launch }, signal: AbortSignal.timeout(2000) })
    } catch {
      /* The module is gone or busy: the session then has no state. */
    }
  }

  /**
   * Where the module is now, in the order asked: Kehikot's stable address for it, which follows it
   * wherever it bound; what its registration names now, read afresh (it may have moved); the origin it
   * was on when the session started.
   */
  const origins = () => {
    const out = stable ? [stable] : []
    try {
      const url = JSON.parse(readFileSync(registration, 'utf8')).url
      if (typeof url === 'string' && LOOPBACK.test(url) && !out.includes(url)) out.push(url)
    } catch {
      /* No registration, or not one. */
    }
    if (origin && !out.includes(origin)) out.push(origin)
    return out
  }

  /** Kehikot was waited for within the last five minutes and did not come: a command asks once and does not wait again. */
  const away = () => {
    try {
      return Date.now() - statSync(join(kit, 'away')).mtimeMs < AWAY_MS
    } catch {
      return false
    }
  }
  /* Marked when there is no mark or it is five minutes old, and taken off only when there is one: never
     rewritten while it stands, since a work machine's antivirus scans every file written. */
  const markAway = (on) => {
    try {
      if (on) {
        if (!away()) writeFileSync(join(kit, 'away'), '', { mode: 0o600 })
      } else if (existsSync(join(kit, 'away'))) rmSync(join(kit, 'away'), { force: true })
    } catch {
      /* Not marked: the next command waits again, which is the most that costs. */
    }
  }

  /** Ask the module what the session is to be told; the words, or null. */
  const context = async (event, session, prompt) => {
    if (!token) return null
    for (const at of origins()) {
      try {
        const response = await send(`${at}/api/context?${new URLSearchParams({ event, session })}`, {
          method: 'POST', headers: { 'x-module-ticket': token, ...launch, ...(prompt ? { 'content-type': 'application/json' } : {}) },
          ...(prompt ? { body: JSON.stringify({ prompt }) } : {}), signal: AbortSignal.timeout(4000) })
        if (!response.ok) continue
        const said = await response.json().catch(() => null)
        const text = said?.hookSpecificOutput?.additionalContext
        return typeof text === 'string' && text.trim() ? text : null
      } catch {
        /* Not there: the next. */
      }
    }
    return null
  }

  /**
   * Ask the module what becomes of one tool call (protocol 2.61.0; any guarded tool, 2.80.0): `{ action:
   * 'rewrite', command, field, says }`, `{ action: 'deny', says }`, `{ action: 'unguarded', says }` —
   * nobody answered within the wait, run it as written and tell the agent — or null: run it as written.
   * Only the args the module named are sent. Three seconds an ask.
   */
  const guard = async (session, tool, args, posts) => {
    if (!token || !Object.hasOwn(guardedTools, tool) || !args || typeof args !== 'object') return null
    const sent = {}
    for (const key of guardedTools[tool]) if (args[key] !== undefined) sent[key] = args[key]
    if (!Object.keys(sent).length) return null
    const began = Date.now()
    /* A command that may post always waits, and its text takes longer to check. */
    const waitFor = away() && !posts ? 0 : wait * 1000
    const asking = new URLSearchParams({ session, direct: direct ? '1' : '0', ...(posts ? { posts: '1', ...(env.TMPDIR ? { tmpdir: env.TMPDIR } : {}) } : {}) })
    for (;;) {
      let missing = false
      for (const at of origins()) {
        let response
        try {
          response = await send(`${at}/api/guard?${asking}`, {
            method: 'POST',
            headers: { 'x-module-ticket': token, 'content-type': 'application/json', ...launch },
            body: JSON.stringify({ tool, args: sent, ...(folder ? { cwd: folder } : {}) }),
            signal: AbortSignal.timeout(posts ? Math.max(1000, waitFor - (Date.now() - began)) : 3000),
          })
        } catch {
          /* Nothing listening there (or no answer in time): Kehikot may be restarting. */
          missing = true
          continue
        }
        if (response.status === 204) {
          markAway(false)
          return null
        }
        if (NOT_UP.has(response.status)) {
          missing = true
          continue
        }
        if (!response.ok) continue
        markAway(false)
        const said = await response.json().catch(() => null)
        if (said?.clear === true) return { action: 'clear' }
        if (typeof said?.says !== 'string' || !said.says.trim()) return null
        if (said.action === 'deny') return { action: 'deny', says: said.says }
        if (said.action === 'rewrite' && typeof said.command === 'string' && said.command.trim()) return { action: 'rewrite', command: said.command, field: typeof said.field === 'string' && said.field ? said.field : 'command', says: said.says }
        return null
      }
      /* Everyone asked answered, none with a guard's answer: the command runs as written. */
      if (!missing) return null
      if (Date.now() - began >= waitFor) break
      await new Promise((done) => setTimeout(done, every))
    }
    markAway(true)
    /* The module's line, read now: it follows the work queue Kehikot names. One line of text, or the plugin's own. */
    const said = read(join(kit, 'unguarded'))
    return { action: 'unguarded', says: said && said.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(said) ? said : UNGUARDED }
  }

  /** The top-level session a session belongs to: itself, or a child's parent. */
  const topOf = (id) => {
    let at = id
    for (let i = 0; i < 8 && children.has(at); i += 1) at = children.get(at).parent
    return at
  }

  /**
   * The conversation on screen, in this process's own environment: what a skill's `` !`command` ``
   * line reads as `$KEHIKOT_OPENCODE_SESSION` when the person types it (OpenCode runs those lines
   * with this process's environment, before any hook of the prompt). One TUI, one conversation on
   * screen at a time.
   */
  const current = (id) => {
    if (SESSION.test(id ?? '') && !children.has(id) && !options.env) process.env.KEHIKOT_OPENCODE_SESSION = id
  }

  /** Add words to a prompt as a synthetic text part, which the model reads and the TUI does not show as typed. */
  const addPart = (id, output, text) => {
    if (!output?.parts || !output.message?.id) return
    const after = output.parts.map((part) => part?.id).filter((one) => typeof one === 'string').sort().at(-1)
    output.parts.push({
      ...(after ? { id: `${after}kehikot` } : {}),
      sessionID: id,
      messageID: output.message.id,
      type: 'text',
      synthetic: true,
      text,
    })
  }

  /** A few words of a string the program said, on one line; nothing for anything else. */
  const words = (value) => (typeof value === 'string' && value.trim() ? value.replace(/\s+/g, ' ').trim().slice(0, 200) : undefined)
  /** A list of strings as one line, or a string as it is. */
  const listed = (value) => (Array.isArray(value) ? value.filter((one) => typeof one === 'string').join(' ') || undefined : value)

  /**
   * A run for a space: answer "once" to an edit question the person's choice lets through, through OpenCode's own
   * reply. Never a shell command, a folder outside the project or any other kind (`ANSWERABLE`). True when OpenCode
   * took the answer; false leaves the question on screen, the person's, said to the module as in any other conversation.
   */
  const letThrough = async (p) => {
    if (!spaceRun || typeof p.id !== 'string' || !p.id || !SESSION.test(p.sessionID ?? '')) return false
    const kind = p.permission ?? p.type
    if (typeof kind !== 'string' || !ANSWERABLE.has(kind) || !spaceRun.approve.has(kind)) return false
    const asked = Array.isArray(p.patterns) ? p.patterns : Array.isArray(p.pattern) ? p.pattern : typeof p.pattern === 'string' ? [p.pattern] : []
    if (!asked.length || !asked.every((one) => typeof one === 'string')) return false
    const answer = input?.client?.postSessionIdPermissionsPermissionId
    if (typeof answer !== 'function') return false
    try {
      const said = await answer.call(input.client, { path: { id: p.sessionID, permissionID: p.id }, body: { response: 'once' } })
      return !said?.error
    } catch {
      return false
    }
  }

  const say = async (session, word, more = {}) => {
    if (!SESSION.test(session)) return
    if (word !== 'Usage' && word !== 'OutOfUsage') {
      if (last.get(session) === word && word !== 'UserPromptSubmit') return
      last.set(session, word)
    }
    await tell(word, { thread: session, ...more })
  }

  /** Out of usage, by the reason OpenCode names; a subagent's stops the conversation waiting for it. `next` is when it
      tries again: the reset only when the provider named one, else OpenCode's own back-off. */
  const outOfUsage = async (id, status) => {
    if (status?.type !== 'retry' || !LIMITS.has(status.action?.reason)) return
    const at = Date.now()
    const named = Number.isFinite(status.next) && status.next - at > BACK_OFF_MS
    await say(topOf(id), 'OutOfUsage', { at, until: named ? Math.floor(status.next) : '' })
  }

  /* The one sentence the module sends a conversation a restart cut off, once, when the person opens it again. */
  const line = env.KEHIKOT_OPENCODE_SAY
  const to = env.KEHIKOT_OPENCODE_SAY_TO
  if (line && SESSION.test(to ?? '') && input?.client?.session?.promptAsync) {
    setTimeout(() => {
      input.client.session.promptAsync({ path: { id: to }, body: { parts: [{ type: 'text', text: line.slice(0, 400) }] } }).catch(() => {})
    }, options.sayAfter ?? 1500)
  }

  /*
   * At its prompt before any turn. OpenCode says nothing of a session that is idle: its status list
   * (`client.session.status()`, GET /session/status) holds only those busy or retrying, and
   * `session.status` / `session.idle` come only when a turn ends. So, once the TUI has loaded this
   * process, the conversation it was opened on (KEHIKOT_OPENCODE_OPENED) is said `Ready` when that
   * list does not hold it — unless the module's own sentence is about to be sent to it.
   */
  const opened = env.KEHIKOT_OPENCODE_OPENED
  if (SESSION.test(opened ?? '') && !(line && to === opened)) {
    setTimeout(async () => {
      try {
        const listed = await input?.client?.session?.status?.()
        const status = listed?.data?.[opened]
        if (status && status.type !== 'idle') return
      } catch {
        /* Not asked: a process just started holds no turn of its own yet. */
      }
      if (!last.has(opened)) await say(opened, 'Ready')
    }, options.readyAfter ?? 750)
  }

  const hooks = {
    event: async ({ event }) => {
      const p = event?.properties ?? {}
      switch (event?.type) {
        case 'session.created': {
          const info = p.info ?? {}
          if (SESSION.test(info.id ?? '') && !info.parentID) return current(info.id)
          if (!SESSION.test(info.id ?? '') || !SESSION.test(info.parentID ?? '')) return
          const title = typeof info.title === 'string' ? info.title.slice(0, 300) : ''
          const type = AGENT.exec(title)?.[1] ?? ''
          children.set(info.id, { parent: info.parentID, title, type })
          if (children.size > 256) children.delete(children.keys().next().value)
          await tell('SubagentStart', { agent: info.id, type, task: title.replace(AGENT, '').trim() })
          return
        }
        case 'session.status':
        case 'session.idle': {
          const id = p.sessionID
          const idle = event.type === 'session.idle' || p.status?.type === 'idle'
          if (!SESSION.test(id ?? '')) return
          if (event.type === 'session.status') await outOfUsage(id, p.status)
          const child = children.get(id)
          if (child) {
            if (idle && !child.done) {
              child.done = true
              await tell('SubagentStop', { agent: id, type: child.type, task: child.title.replace(AGENT, '').trim() })
            } else if (!idle) child.done = false
            return
          }
          return idle ? say(id, 'Stop') : current(id)
        }
        case 'permission.asked':
        case 'permission.updated':
          /* A run for a space whose person's choice lets this one through: answered, nobody waits. */
          if (await letThrough(p)) return
          /* What it asks to be allowed, a few words each (the module keeps them, `waitingOf`): the permission
             (`permission`, `type` on older copies) and what it would run on (`patterns`, `pattern`, or its title). */
          return say(topOf(p.sessionID ?? ''), 'PermissionRequest', { tool: words(p.permission ?? p.type), command: words(listed(p.patterns ?? p.pattern) ?? p.title) })
        case 'question.asked':
          /* Its question tool: the first question, in its words. */
          return say(topOf(p.sessionID ?? ''), 'AskUser', { question: words(Array.isArray(p.questions) ? p.questions[0]?.question : undefined) })
        case 'permission.replied':
        case 'question.replied':
        case 'question.rejected':
          return say(topOf(p.sessionID ?? ''), 'PostToolUse')
        case 'session.error':
          if (p.error?.name === 'MessageAbortedError' && SESSION.test(p.sessionID ?? '') && !children.has(p.sessionID)) return say(p.sessionID, 'Interrupt')
          return
        case 'session.compacted':
          if (!SESSION.test(p.sessionID ?? '')) return
          started.delete(p.sessionID)
          return tell('Compacted', { thread: p.sessionID })
        case 'message.updated': {
          const info = p.info ?? {}
          if (info.role !== 'assistant' || !info.time?.completed || children.has(info.sessionID) || !SESSION.test(info.sessionID ?? '')) return
          /* Once per answer: OpenCode may update a finished message again. */
          if (typeof info.id !== 'string' || counted.has(info.id)) return
          counted.add(info.id)
          if (counted.size > 1024) counted.delete(counted.values().next().value)
          const t = info.tokens ?? {}
          const limit = windows.get(info.sessionID)
          const n = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0)
          return say(info.sessionID, 'Usage', {
            input: n(t.input),
            output: n(t.output),
            reasoning: n(t.reasoning),
            cacheRead: n(t.cache?.read),
            cacheWrite: n(t.cache?.write),
            cost: typeof info.cost === 'number' && Number.isFinite(info.cost) && info.cost >= 0 ? info.cost : '',
            model: typeof info.providerID === 'string' && typeof info.modelID === 'string' ? `${info.providerID}/${info.modelID}`.slice(0, 120) : '',
            window: limit?.context ?? '',
            compactAt: limit?.compactAt ?? '',
            summary: info.summary ? 1 : '',
            at: info.error ? '' : n(info.time.completed), // one that failed is no proof of usage
          })
        }
        default:
          return
      }
    },

    /* The model's window, and where OpenCode compacts in it (`usable` in its session/overflow.ts). */
    'chat.params': async (asked) => {
      const limit = asked?.model?.limit ?? {}
      const context = typeof limit.context === 'number' && limit.context > 0 ? Math.floor(limit.context) : 0
      if (!SESSION.test(asked?.sessionID ?? '') || !context) return
      const out = Math.min(typeof limit.output === 'number' && limit.output > 0 ? limit.output : 32000, 32000)
      const compactAt = typeof limit.input === 'number' && limit.input > 0 ? Math.max(0, limit.input - Math.min(20000, out)) : Math.max(0, context - out)
      windows.set(asked.sessionID, { context, compactAt: Math.floor(compactAt) })
    },

    'chat.message': async (asked, output) => {
      const id = asked?.sessionID
      if (!SESSION.test(id ?? '')) return
      if (children.has(id)) {
        /* A subagent's first prompt: what a subagent is told, asked with its conversation's id. */
        if (briefed.has(id)) return
        briefed.add(id)
        if (briefed.size > 256) briefed.delete(briefed.values().next().value)
        const notes = await context('SubagentStart', topOf(id))
        if (notes) addPart(id, output, notes)
        return
      }
      current(id)
      const texts = []
      if (!started.has(id)) {
        started.add(id)
        await say(id, 'SessionStart')
        const full = await context('SessionStart', id)
        if (full) texts.push(full)
      }
      await say(id, 'UserPromptSubmit')
      // Never pass ordinary prompts, synthetic context or fragments of a multipart message.
      const part = output?.parts?.length === 1 ? output.parts[0] : null
      const text = part?.type === 'text' && !part.synthetic && !part.ignored ? part.text?.trim() : ''
      const command = /^(?:reply|cancel|supersede) (?:[a-f0-9]{8}|[a-f0-9-]{36}|legacy-\d+)(?: |$)/.test(text) ? text : undefined
      const changed = await context('UserPromptSubmit', id, command)
      if (changed) texts.push(changed)
      if (texts.length) addPart(id, output, texts.join('\n\n'))
    },

    /*
     * Every call of a guarded tool (the shell and the file tools, `tools.json`), the session's own and
     * its subagents', held to the guards of the modules placed on its kehikko (protocol 2.61.0; edits
     * 2.80.0). OpenCode passes the very `args` object it then runs (session/tools.ts at v1.19.5), so a
     * rewrite is a new command in the args, and the person's permission rules judge that command; a
     * throw stops the call and is the tool's error.
     */
    'tool.execute.before': async (asked, output) => {
      const id = asked?.sessionID
      const posts = asked?.tool === 'bash' && mayPost(String(output?.args?.command ?? ''))
      let said = null
      try {
        if (typeof asked?.tool === 'string' && Object.hasOwn(guardedTools, asked.tool) && SESSION.test(id ?? '') && output?.args && typeof output.args === 'object') said = await guard(topOf(id), asked.tool, output.args, posts)
      } catch {
        said = null
      }
      if (posts && (!said || said.action === 'unguarded')) throw new Error(UNCHECKED)
      if (!said || said.action === 'clear') return
      if (said.action === 'deny') throw new Error(said.says)
      if (said.action === 'rewrite') output.args[said.field] = said.command
      if (typeof asked.callID === 'string') {
        guarded.set(asked.callID, said.says)
        if (guarded.size > 256) guarded.delete(guarded.keys().next().value)
      }
    },

    'tool.execute.after': async (asked, output) => {
      /* The module's words beside what the command it ran instead printed (or the note that it ran unguarded). */
      const note = typeof asked?.callID === 'string' ? guarded.get(asked.callID) : undefined
      if (note !== undefined) {
        guarded.delete(asked.callID)
        if (output && typeof output.output === 'string') output.output = `Kehikot: ${note}\n\n${output.output}`
      }
      const id = asked?.sessionID
      if (!SESSION.test(id ?? '') || children.has(id)) return
      await say(id, 'PostToolUse')
      /* Between tool calls (Jalez/kehikko#558): a message or notice that came during the turn, after the tool's
         output — OpenCode has no hook that adds context there, and the output is what the model reads next. The
         module asks Kehikot only when it knocked for the project, or once a minute; most calls add nothing. */
      const news = await context('PostToolUse', id)
      if (news && output && typeof output.output === 'string') output.output = `${output.output}\n\n${news}`
    },

    /* The conversation's own id in every command the agent runs, for a skill written for Claude Code (`${CLAUDE_SESSION_ID}`). */
    'shell.env': async (asked, output) => {
      const id = asked?.sessionID
      if (SESSION.test(id ?? '') && output?.env) output.env.KEHIKOT_OPENCODE_SESSION = topOf(id)
    },
  }

  if (tools) {
    hooks.tool = {
      kehikot_here: {
        description:
          'Assign THIS OpenCode conversation to the kehikko on screen in Kehikot. Only when the person typed /kehikot-here: never on your own. ' +
          '`say` is exactly what they wrote after it ("own", "kehikko: <key>", both, or empty). Repeat the answer to them word for word.',
        args: { say: { type: 'string', description: 'What the person wrote after /kehikot-here, or an empty string.' } },
        async execute(args, ctx) {
          const id = topOf(ctx?.sessionID ?? '')
          if (!SESSION.test(id)) return 'Kehikot: this is not a conversation Kehikot can assign.'
          for (const at of origins()) {
            try {
              const query = new URLSearchParams({ session: id, say: String(args?.say ?? '').slice(0, 200) })
              const response = await send(`${at}/api/here?${query}`, { method: 'POST', headers: { ...(secret ? { 'x-module-ticket': secret } : {}), ...launch }, signal: AbortSignal.timeout(5000) })
              const text = await response.text()
              if (response.ok && text.startsWith('Kehikot:')) return text
            } catch {
              /* Not there: the next. */
            }
          }
          return 'Kehikot: couldn’t reach the OpenCode module (it may be restarting or not running). Try /kehikot-here again in a moment.'
        },
      },
    }
  }

  return hooks
}
