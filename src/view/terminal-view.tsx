import '@xterm/xterm/css/xterm.css'
import { TerminalView as SharedView } from 'kehikot-agent-kit/page/terminal-view'

import type { Command, Elsewhere } from '../../live.ts'
import type { Context } from '../../meter.ts'
import type { State } from '../../program.ts'

/*
 * One view of one run: the kit's (`kehikot-agent-kit/page/terminal-view`), the same in every agent module, told what
 * this module's server says (`Said`) and the commands it takes (`Command`). The emulator's stylesheet is this page's.
 */
export { keyGate, type Standing, type Target } from 'kehikot-agent-kit/page/terminal-view'

/**
 * The server's own word about the run, and one of the page's: `typed` is said
 * here, by the view, the first time a PERSON types into it (the kit's `SaidTyped`).
 */
export interface Said {
  session?: string | null
  label?: string
  opened?: string
  /** Whether the program has a record of the session yet. */
  exists?: boolean
  typed?: boolean
  /** What the session's program says it is doing, when it has said; null takes back what was said. */
  state?: State | null
  since?: number
  /**
   * The session is open in another process that cannot be attached to, and
   * nothing was started: who has it. Said just before the socket is closed.
   */
  elsewhere?: Elsewhere
  /** This is a view of a session OpenCode runs in the background: the process that holds it. */
  background?: Elsewhere
  /** This is a copy, opened on purpose beside another process that has the conversation: that process. */
  copyOf?: Elsewhere
  /** The session was resumed without the program having been asked whether it runs elsewhere, and why. */
  unchecked?: 'too-old' | 'failed'
  /** Why folders on the project's list were not given to the session when it was started, a sentence each. */
  leftOut?: string[]
  /**
   * The project's folder was renamed while the session ran: where it is now, or null when the
   * program runs in its project's folder. Said on opening and when the server follows a rename.
   */
  moved?: string | null
  /** The folder the program was started in, and still has as its project root. */
  cwd?: string
  /**
   * The project's "Other folders sessions may work in" are not the ones the session was started
   * with (`changed`), or are again (`same`): they apply when it restarts. Said on opening and on a save.
   */
  folders?: 'changed' | 'same'
  /** The session's context (meter.ts), and why Compact and Clear cannot be pressed now — null when they can. */
  meter?: { session: string; context: Context | null; ready: string | null }
  /** The server's answer to Compact or Clear: typed, or why not. */
  commanded?: { which: Command; ok: boolean; why?: string }
}

export const TerminalView = SharedView<Said, Command>
