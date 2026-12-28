import { topOf } from 'kehikot-agent-kit/serve/top'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { delimiter, join } from 'node:path'
import { runnable, toolDirs, installPath, BINARY, find, supports, environment } from './programDiscovery.ts'
import { type Install, type State, type Running, type Active, type Program } from './programTypes.ts'
import { SESSION_ID, folderOfRecord, settled, lineageOf, sessions } from './programSessions.ts'
export { type Found, type Able, type Backgrounded, type Active, type ActiveStatus, type Running, type State, type Recorded, type Install, type Program } from './programTypes.ts'
export { home, dataDir, databaseFile, nativeOf, npmPrefix, versionOf } from './programDiscovery.ts'
export { LABEL_CHARS, isDefaultTitle, sessionsQuery, folderOfRecord, recordFile, headOf, learnSession, learnedSession, lineageOf } from './programSessions.ts'

/** A place's name: one line, no control characters, never starting with a dash, short (the agent kit's). */
export { sessionName } from 'kehikot-agent-kit/serve/names'

/* ------------------------------------------------------------------------ *
 * How it is installed
 * ------------------------------------------------------------------------ */

/**
 * How OpenCode is installed, from its own README (anomalyco/opencode, v1.19.5):
 *
 *     curl -fsSL https://opencode.ai/install | bash
 *     brew install anomalyco/tap/opencode   # macOS and Linux (recommended, always up to date)
 *     npm i -g opencode-ai@latest
 *
 * Read 2026-10-31. The installer script puts the binary in `~/.opencode/bin` and, unless told
 * `--no-modify-path`, adds that folder to the person's shell files: this module tells it not to
 * (`find` looks there anyway). Neither line asks for admin rights. That installer and the tap
 * install OpenCode 1; OpenCode 2 (`@opencode/cli`, `anomalyco/tap/opencode-v2`) is a separate line
 * this module was not checked against.
 *
 * It is DATA. Nothing in this file runs it: `live.ts` does, in a pty the person is looking at, and
 * only after a press in the page. Choosing a provider and signing in is OpenCode's own
 * (`/connect`) afterwards; this module never reads or writes its keys.
 */
const SOURCE = 'https://opencode.ai/docs'
const CHECKED = '2026-10-31'

/** Whether Homebrew is here: `brew` on PATH, or in either of Homebrew's usual prefixes. */
export function hasBrew(env: NodeJS.ProcessEnv = process.env): boolean {
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) if (runnable(join(dir, 'brew'))) return true
  return toolDirs(env).some((dir) => runnable(join(dir, 'brew')))
}

/** The project's own tap, which its README recommends and which needs no admin rights. */
export const BREW_LINE = 'brew install anomalyco/tap/opencode'
/** The vendor's installer, into `~/.opencode/bin`, without touching the person's shell files. */
export const CURL_LINE = 'curl -fsSL https://opencode.ai/install | bash -s -- --no-modify-path'

/** The install command, the first that applies, none of which asks for admin rights. */
export function installFor(env: NodeJS.ProcessEnv = process.env): Install {
  return hasBrew(env)
    ? { line: BREW_LINE, lands: 'Homebrew’s bin folder', source: SOURCE, checked: CHECKED }
    : { line: CURL_LINE, lands: '~/.opencode/bin', source: SOURCE, checked: CHECKED }
}

/** The install command, or the stand-in a test names (`KEHIKOT_OPENCODE_INSTALL_LINE`, from the environment of whoever started this server). */
function install(env: NodeJS.ProcessEnv = process.env): Install {
  const said = env.KEHIKOT_OPENCODE_INSTALL_LINE
  const chosen = installFor(env)
  return said ? { ...chosen, line: said } : chosen
}

function installEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, PATH: installPath(env) }
}

/* eslint-disable-next-line no-control-regex */
const ESCAPES = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g

/** Terminal output as plain text. */
export function plain(output: string): string {
  return output.replace(ESCAPES, '').replace(/\r/g, '')
}

/** Whether an installer failed for lack of permission to write where it was asked to. */
export function deniedWrite(output: string): boolean {
  return /\bEACCES\b|permission denied/i.test(plain(output))
}

/**
 * What the person is told when the installer ended and no binary was found: plain words and the
 * next step, never a stack. The whole output stays in the terminal ("See the log").
 */
function explain(output: string, exitCode: number, ran: string, env: NodeJS.ProcessEnv = process.env): string {
  const text = plain(output)
  if (exitCode === 0) return 'The installer finished, but OpenCode was not found afterwards. See the log.'
  if (deniedWrite(text)) return `The installer can't write where it was asked to. Check that the folder is yours, or install OpenCode another way: ${SOURCE}`
  if (exitCode === 127 || /(curl|bash|brew): (command )?not found/i.test(text)) {
    return ran.startsWith('brew') ? `Homebrew was not found. Install OpenCode with its installer instead: ${CURL_LINE}` : `curl was not found. Install OpenCode another way: ${SOURCE}`
  }
  if (/could not resolve host|failed to connect/i.test(text)) return 'The installer could not reach the internet. Check the connection and try again.'
  return `The installer exited with ${exitCode}. See the log, or run ${ran || installFor(env).line} in a terminal.`
}

/* ------------------------------------------------------------------------ *
 * What it says it is doing: the plugin's words
 * ------------------------------------------------------------------------ */

/**
 * The words the session's plugin (`plugin/opencode/kehikot.js`) posts, and what OpenCode said that
 * made it post them — read from its bus and hooks at v1.19.5:
 *
 *     SessionStart       chat.message, the first prompt of a session in this process (or after it was compacted)
 *     UserPromptSubmit   chat.message, every prompt of a top-level session
 *     PostToolUse        tool.execute.after; permission.replied, question.replied (back to work)
 *     PermissionRequest  permission.asked (permission.updated on older copies): an approval is on screen
 *     AskUser            question.asked: OpenCode's question tool waits for an answer
 *     Stop               session.status idle (session.idle on older copies) of a top-level session
 *     Interrupt          session.error with MessageAbortedError (Esc)
 *     Compacted          session.compacted
 *     SubagentStart      session.created with a parentID (the task tool's child session)
 *     SubagentStop       session.status idle of such a child
 *     Usage              message.updated of a finished assistant message: tokens, cost, model (meter.ts)
 *     Ready              the plugin's own, once at start: the conversation it was opened on is not in
 *                        `client.session.status()` as busy or retrying (OpenCode keeps only those; idle
 *                        is absent, and no event says it) — at its prompt before any turn
 *
 * A permission or question in a child session is said of its top-level session, which waits on it.
 * A question asked in prose is a turn that ended, `finished` like any other. A person typing into a
 * session that was waiting for them is the answer as well (live.ts).
 */
const SIGNALS: Record<string, State> = {
  UserPromptSubmit: 'working',
  PostToolUse: 'working',
  PermissionRequest: 'needs-you',
  AskUser: 'needs-you',
  Stop: 'finished',
  Interrupt: 'finished',
}

/** Every word the plugin may post; anything else is dropped. */
export const WORDS: readonly string[] = ['Ready', 'SessionStart', 'UserPromptSubmit', 'PostToolUse', 'PermissionRequest', 'AskUser', 'Stop', 'Interrupt', 'Compacted', 'SubagentStart', 'SubagentStop', 'Usage', 'OutOfUsage']

/* ------------------------------------------------------------------------ *
 * Which process was started on which conversation
 * ------------------------------------------------------------------------ */

/** The ps this machine has, by its full path. */
const PS = ['/bin/ps', '/usr/bin/ps']

/**
 * `ps -axo pid=,command=` output: each `opencode` process started on a session, as `session → pid`.
 * Only the program itself (its file is named `opencode`, or `.opencode` behind npm's launcher),
 * and only `--session <id>`, `--session=<id>` or `-s <id>` — before any `--prompt`, whose text is
 * a person's or a task's words, whatever they spell.
 */
export function readPs(text: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const raw of text.split('\n')) {
    const said = /^\s*(\d+)\s+(.*)$/.exec(raw)
    if (!said) continue
    const pid = Number(said[1])
    const words = said[2]!.split(/\s+/)
    const program = words.findIndex((word) => /(^|\/)\.?opencode$/.test(word))
    if (program < 0 || !Number.isSafeInteger(pid) || pid <= 1) continue
    const rest = words.slice(program + 1)
    for (let i = 0; i < rest.length; i += 1) {
      const word = rest[i]!
      /* A task's brief rides last, behind `--prompt` (`start` in live.ts): words, never options. */
      if (word === '--prompt' || word.startsWith('--prompt=')) break
      const id = word === '--session' || word === '-s' ? rest[i + 1] : word.startsWith('--session=') ? word.slice('--session='.length) : undefined
      if (id && SESSION_ID.test(id) && !out.has(id)) out.set(id, pid)
    }
  }
  return out
}

/**
 * Every conversation an `opencode` process was started on, in any folder (`ps` reads; nothing is
 * started). One started with no id, or moved to another conversation since, is not seen: OpenCode
 * holds no lock per conversation to ask. A failure is `failed`, never an empty list.
 */
async function active(_file: string, env: NodeJS.ProcessEnv = process.env): Promise<Running> {
  const said = env.KEHIKOT_OPENCODE_PS
  const ps = said !== undefined ? (said && runnable(said) ? said : undefined) : PS.find(runnable)
  if (!ps) return { known: false, why: 'failed' }
  const text = await new Promise<string | null>((done) => {
    execFile(ps, ['-axo', 'pid=,command='], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => done(error ? null : String(stdout ?? '')))
  })
  if (text === null) return { known: false, why: 'failed' }
  const out: Active[] = []
  for (const [session, pid] of readPs(text)) {
    out.push({ session, kind: 'interactive', called: 'an OpenCode process', handle: null, pid, cwd: (await folderOfRecord(session, env)) ?? '', startedAt: null, name: '', state: null, status: null })
  }
  return { known: true, active: out }
}

/* ------------------------------------------------------------------------ *
 * The arguments
 * ------------------------------------------------------------------------ */

/**
 * A new session: no arguments of its own — OpenCode chooses the id. The settings' `--model` and
 * `--agent` are added by whoever starts it, and everything else rides on `OPENCODE_CONFIG_DIR`.
 *
 * ## Why not in the background
 *
 * `opencode` runs its TUI and its server in one process (the server in a worker); `opencode serve`
 * and `opencode attach` could split them, but a session's doors, plugin and skills are this
 * process's configuration folder, so a session started here is a child of this module's process
 * and ends with it. The next open of its place resumes it by id (`--session`).
 */
const fresh = (): string[] => []

/**
 * A recorded session. OpenCode's TUI takes `--prompt` only on its home screen (a new session), not
 * with `--session`: the one sentence this module may send a resumed conversation is sent by its
 * plugin instead (`KEHIKOT_OPENCODE_SAY`, live.ts), so `line` is not an argument here.
 */
const resume = (id: string): string[] => {
  if (!SESSION_ID.test(id)) throw new Error('that is not a session id')
  return ['--session', id]
}

/** A run's id before OpenCode names its session: spelled as a session id, never one OpenCode made. */
const newId = (): string => `ses_kehikot${randomBytes(12).toString('hex')}`

export const PROGRAM: Program = {
  /* Protocol 2.126.0: OpenCode's own plan agent; the edit and bash permissions are denied in the session's folder. */
  readOnly: () => ['--agent', 'plan'],
  name: 'OpenCode',
  binary: BINARY,
  find,
  supports,
  newId,
  isId: (id) => SESSION_ID.test(id),
  fresh,
  resume,
  settled,
  topOf: (projectPath, id) => topOf(id, (one) => lineageOf(projectPath, one)),
  sessions,
  install,
  installEnvironment,
  explain,
  environment,
  signal: (event) => (Object.hasOwn(SIGNALS, event) ? SIGNALS[event]! : null),
  active,
}
