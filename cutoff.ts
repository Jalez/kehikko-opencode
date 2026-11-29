/**
 * What a conversation's own record says about how it ended: nothing, kept for the shape the record
 * and the page share.
 *
 * ## What OpenCode has
 *
 * OpenCode keeps conversations in a database, not in a transcript file this module reads
 * (program.ts, `recordFile` is null), so nothing here is ever handed a transcript: `midTurn` and
 * `movedOn` say no. A turn a restart cut off is told by the
 * `working` mark this module keeps in its own record while a conversation works (`recover` in
 * live.ts), and that is the one kind said (`turn`). OpenCode writes nothing about background work
 * a process's end cut off, so `cutOffs` finds none.
 */

/** Which way something did not finish: `turn` is a turn a restart cut off. The others are kept for the record's format. */
export type CutKind = 'turn' | 'ended' | 'stopped' | 'failed'

export interface CutOff {
  /** When it was found, in milliseconds. */
  at: number
  kind: CutKind
  /** One line, for the person. */
  summary: string
  tasks: number
}

export const SUMMARY_CHARS = 90

/** What the person's own words start with in what Kehikot types into a conversation (`typedMessages`): an answer from the Inbox is theirs, a module's report or another session's note (under `⟦…⟧` too) is not. */
export const PERSON_FRAME = '\u27e6Your person via '

/** Background work a conversation's end cut off. OpenCode writes none. */
export function cutOffs(_text: string): CutOff[] {
  return []
}

/** Whether the person said something after `after`. There is no transcript to read it from: no. */
export function movedOn(_text: string, _after: number, _except: readonly string[] = []): boolean {
  return false
}

/** When the person last said something: not read (see above), so never. Typing in this module's terminal and the conversation going to work say it instead (`engagedAfter` in live.ts). */
export function lastPrompt(_text: string, _except: readonly string[] = []): number {
  return Number.NEGATIVE_INFINITY
}

/** Whether the last turn was still under way. There is no transcript to read it from: no (the `working` mark says it). */
export function midTurn(_text: string): boolean {
  return false
}

/** The words for what was cut off: the label's tail, and the detail. */
export function cutOffWords(open: readonly CutOff[]): { said: string; detail: string } {
  if (open.some((one) => one.kind === 'turn')) {
    return { said: 'its turn was cut off when Kehikot restarted', detail: 'Open it to carry on: it is told what happened when you do, unless “Resume conversations cut off by a restart” is off.' }
  }
  const count = open.reduce((sum, one) => sum + one.tasks, 0)
  const tasks = `${count} background task${count === 1 ? '' : 's'}`
  return { said: `${tasks} ${count === 1 ? 'was' : 'were'} cut off or failed`, detail: open.map((one) => one.summary).join('; ') }
}
