import { type Top } from 'kehikot-agent-kit/serve/top'

/**
 * The contract for one agent. program.ts assembles the implementation from
 * programDiscovery.ts (finding and checking the CLI) and programSessions.ts
 * (reading its conversations), and supplies launch and installation details.
 *
 * What a program has to answer, and it is the whole list:
 *
 *  1. **Where is the binary?** (`find`) The desktop app starts modules with a thin PATH.
 *  2. **Can this copy do what is asked of it?** (`supports`)
 *  3. **How is a new session started, and how is one resumed?** (`fresh`, `resume`) As argv.
 *  4. **Does a session exist yet, and under which id?** (`settled`) OpenCode chooses a new
 *     session's id itself (`ses_…`) and creates it at the first prompt; the session's own plugin
 *     then names it (`learnSession`).
 *  5. **Which sessions does it hold for a folder?** (`sessions`) Read from its database.
 *  6. **How is it installed?** (`install`)
 *  7. **Can it say what it is doing?** (`signal`) Through the plugin this module gives each
 *     session for its one process (`plugin/opencode/kehikot.js`), which hears OpenCode's own bus.
 *  8. **Is a session already open in another process?** (`active`) OpenCode holds no lock per
 *     session; a process started on one (`--session <id>`) says so in its arguments.
 *
 * ## What is never here
 *
 * A prompt of anybody's but the person's: the person types. The one sentence this module ever
 * sends is its own, fixed, to a conversation a restart cut off mid-turn, when the person opens it
 * again, behind a setting they can turn off (`RESUME_LINE` in live.ts). And no flag that widens
 * what the program may do: no `--auto` (which approves every permission not denied), nothing that
 * lowers a permission the person set. (A conversation Kehikot starts for a space has its edit
 * questions — never a shell command's — answered by its own plugin, as the person chose for those — `spaceRunRule` in
 * settings.ts — and still nothing on its command line.) A session opened here can do exactly what `opencode` would
 * do in any terminal in that folder, plus the doors and skills of its kehikko.
 *
 * ## Every command line this module ever runs, and it is the whole list
 *
 *     opencode --version                               once per binary: which release
 *     opencode --help                                  once per binary: which options it has
 *     opencode [--model <m>] [--agent <a>]             a new session (TUI, in the project's folder)
 *     opencode --session <ses_…> [--model …] [--agent …]   a session nothing else holds
 *     /usr/bin/sqlite3 -readonly -json <its db> <select>   the sessions of a folder: reads
 *     /bin/ps -axo pid=,command=                       which processes were started on which session: reads
 *
 * Everything per session rides on ONE environment variable, `OPENCODE_CONFIG_DIR`, which OpenCode
 * reads as one more configuration folder after the person's own (anomalyco/opencode
 * `config/paths.ts`, read at v1.19.5): its `opencode.json` (the doors, as `mcp`), its `plugins/`
 * (this module's plugin), its `skills/` (the kehikko's skills). Nothing of the person's
 * configuration is written. Read against the source at v1.19.5 and its docs at opencode.ai; the
 * tests run a stand-in, never a model provider.
 */

export interface Found {
  /** The binary, absolute, or null when no candidate is an executable file. */
  file: string | null
  /** Every directory looked in, in the order it was looked in. */
  looked: string[]
  /** The ones among them that are not from PATH: the usual places an install lands. */
  usual: string[]
}

export interface Able {
  ok: boolean
  /** What this copy lacks, for the sentence on screen. Null when ok, or when nothing could be told. */
  missing: string | null
  /** Whether this copy loads the plugin from a per-run folder: how a session says what it is doing. */
  tells: boolean
  /** Whether this copy can be asked which process was started on which session (its arguments). */
  lists: boolean
  /** Whether this copy takes a display name for a session. OpenCode does not, at start. */
  names?: boolean
  /** Whether this copy takes a configuration folder for one process (`OPENCODE_CONFIG_DIR`): how a session is given its place. */
  configures?: boolean
  /** Whether a session can be given this module's skills (`skills/` in that folder). */
  plugins?: boolean
  /** Whether this copy runs a session in the background that outlives this process. Not as this module starts it. */
  backgrounds?: boolean
  /** Whether the plugin may give OpenCode a tool with a JSON-schema argument (`kehikot_here`): 1.14.49 and later. */
  tools?: boolean
  /** Whether this copy can be held to reading: it reads a session's own configuration folder, where the permissions that hold it are written (`configures`; protocol 2.126.0). */
  reads?: boolean
  /** The release, as `--version` said it; null when it could not be read. */
  version?: string | null
}

/** A session started or woken in the background, or why not. OpenCode never is: the type stays for the interface. */
export type Backgrounded = { ok: true; handle: string; active: Active } | { ok: false; why: string }

/**
 * One conversation a process holds now, as far as can be told: an `opencode` process started with
 * `--session <id>` (or `-s`). A process started with no id and on a conversation since is not
 * seen; OpenCode keeps no lock per conversation to ask (it writes one database for all of them).
 */
export interface Active {
  session: string
  /** Always `interactive` for OpenCode as found: nothing it runs here can be attached to. */
  kind: 'background' | 'interactive' | 'other'
  called: string
  /** What `attach` would take. Null. */
  handle: string | null
  pid: number | null
  cwd: string
  startedAt: number | null
  name: string
  state?: State | null
  status?: ActiveStatus | null
}

export type ActiveStatus = 'idle' | 'busy' | 'waiting' | 'shell'

export type Running = { known: true; active: Active[] } | { known: false; why: 'too-old' | 'failed' }

/** What a session is doing, as far as its program says. */
export type State = 'working' | 'needs-you' | 'finished'

/** One session as the program's own records describe it. */
export interface Recorded {
  id: string
  /** What the session is called: its title, or its first prompt while it has OpenCode's default title. `''` when nothing readable was found. */
  label: string
  firstPrompt?: string
  lastPrompt?: string
  prs?: { number: number; url: string }[]
  /** The sessions this conversation was carried on in. OpenCode resumes a conversation under its own id, so none. */
  next?: string[]
  /** When the record last changed, in milliseconds. */
  lastActive: number
  /** What the conversation cost, as OpenCode summed it (its `session.cost`); 0 for nothing priced. */
  cost?: number
  /** The folder OpenCode ran it in (its `session.directory`), when the record names one. */
  folder?: string
}

export interface Install {
  line: string
  lands: string
  source: string
  checked: string
}

export interface Program {
  name: string
  binary: string
  find(env?: NodeJS.ProcessEnv): Found
  supports(file: string): Promise<Able>
  newId(): string
  isId(id: string): boolean
  fresh(id: string, name?: string): string[]
  resume(id: string, name?: string, line?: string): string[]
  /** Protocol 2.126.0: the flags that hold a run to reading, added to every start and resume of a conversation that only reads (its permissions are in its folder: `READ_ONLY_PERMISSION` in skills.ts). */
  readOnly?(): string[]
  settled(projectPath: string, id: string, since: number): Promise<string | null>
  /** The top-level conversation a recorded id belongs to (the kit's sub-agent rule, `topOf`): a sub-agent's is opened as its parent's; `orphan` when that is not here. */
  topOf(projectPath: string, id: string): Promise<Top | null>
  sessions(projectPath: string, also?: readonly string[]): Promise<Recorded[]>
  install(env?: NodeJS.ProcessEnv): Install
  /** The environment the installer runs in: the one given, with the places `curl` and `brew` live added to PATH. */
  installEnvironment(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv
  /** What to tell the person when the installer ended without a binary: plain words and the next step. */
  explain(output: string, exitCode: number, ran: string, env?: NodeJS.ProcessEnv): string
  environment(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv
  signal(event: string): State | null
  /** Enter right after a backslash is a new line of the prompt and sends nothing. Absent: it sends. */
  escapedEnter?: true
  active(file: string, env?: NodeJS.ProcessEnv): Promise<Running>
}
