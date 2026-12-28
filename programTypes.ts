import type * as Shared from 'kehikot-agent-kit/run/program-types'
import type { Found, State } from 'kehikot-agent-kit/run/program-types'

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

export type { Found }

export interface Able extends Shared.Able {
  /** Whether the plugin may give OpenCode a tool with a JSON-schema argument (`kehikot_here`): 1.14.49 and later. */
  tools?: boolean
  /** The release, as `--version` said it; null when it could not be read. */
  version?: string | null
}

/** A session started or woken in the background, or why not. OpenCode never is: the type stays for the interface. */
export type Backgrounded = Shared.Backgrounded

/**
 * One conversation a process holds now, as far as can be told: an `opencode` process started with
 * `--session <id>` (or `-s`). A process started with no id and on a conversation since is not
 * seen; OpenCode keeps no lock per conversation to ask (it writes one database for all of them).
 */
export type { Active } from 'kehikot-agent-kit/run/program-types'

export type { ActiveStatus } from 'kehikot-agent-kit/run/program-types'

export type { Running } from 'kehikot-agent-kit/run/program-types'

/** What a session is doing, as far as its program says. */
export type { State }

/** One session as the program's own records describe it. */
export interface Recorded extends Shared.Recorded {
  /** What the conversation cost, as OpenCode summed it (its `session.cost`); 0 for nothing priced. */
  cost?: number
  /** The folder OpenCode ran it in (its `session.directory`), when the record names one. */
  folder?: string
}

export type { Install } from 'kehikot-agent-kit/run/program-types'

export interface Program extends Shared.Program<Able, Recorded> {
  find(env?: NodeJS.ProcessEnv): Found
  fresh(id: string, name?: string): string[]
  resume(id: string, name?: string, line?: string): string[]
  /** The environment the installer runs in: the one given, with the places `curl` and `brew` live added to PATH. */
  installEnvironment(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv
  /** What to tell the person when the installer ended without a binary: plain words and the next step. */
  explain(output: string, exitCode: number, ran: string, env?: NodeJS.ProcessEnv): string
}
