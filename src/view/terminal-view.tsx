import '@xterm/xterm/css/xterm.css'
import { TerminalView as SharedView, type SessionMessage } from 'kehikot-agent-kit/page/terminal-view'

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
export type Said = SessionMessage<State, Elsewhere, Command, Context>

export const TerminalView = SharedView<Said, Command>
