import { footerItems as items, sessionItem as sessionWithMarks, type FooterState as State, type FooterWords } from 'kehikot-agent-kit/page/footer'
import { contextWords, costSaid, tokensSaid, type Context } from '../../meter.ts'
import { HERE_COMMAND, NONE_CONNECTED, STARTED_HERE } from './conversations.ts'
import { MARKS } from './places.ts'

export { FOOT, SAID_MS, WORKING, STATE_WORDS, clip, contextLevel } from 'kehikot-agent-kit/page/footer'
export type FooterState = State<Context>
export const COMPACT_MEANS = 'Compact: OpenCode’s own /compact, typed at the prompt — the conversation so far is summarised, and the window holds the summary.'
export const CLEAR_MEANS = 'Clear: OpenCode’s own /clear (its /new), typed at the prompt — a new conversation starts here. This one is kept and can be reopened.'

export const footerWords: FooterWords<Context> = {
  program: 'OpenCode', runs: 'OpenCode', compactMeans: COMPACT_MEANS, clearMeans: CLEAR_MEANS,
  hereCommand: HERE_COMMAND, noneConnected: NONE_CONNECTED, startedHere: STARTED_HERE,
  marks: MARKS, contextWords, tokensSaid, costSaid,
}

export const sessionItem = (session: NonNullable<FooterState['session']>) => sessionWithMarks(session, MARKS)
export const footerItems = (state: FooterState) => items(state, footerWords)
