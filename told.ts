import { LIMITS, RESEARCH_COMPLETE_EVENT, oneLine, type TurnKind } from 'kehikot-module-protocol'

/*
 * What the agent is answered when it said how its turn ends (`tell_finished`): what was recorded, and
 * how the person's answer gets back to it. The protocol's `toldReply` is the answer for a conversation
 * that reports its turns' ends and is typed into; these are the others. Pure, and the same file in
 * every agent module.
 */

/** Where what was told stands: in the person's Inbox now, kept until a page of the project is next open in Kehikot, or recorded nowhere. */
export type Standing = 'now' | 'kept' | 'nowhere'

/**
 * Where a conversation is, for what the person does with its question (`answerWay` in live.ts). Since
 * protocol 2.120.0 the Inbox notifies and the person answers in the conversation itself; nothing is
 * typed in for them. Which of these it is only changes where "here" is:
 *
 *  - `typed`, `copy`, `waits`: it is open in Kehikot's terminal (or a copy of it is).
 *  - `elsewhere`, `elsewhere-waits`: it runs in a process this module does not run.
 *  - `unreachable`: it belongs to no place, so the Inbox cannot point at it.
 */
export type AnswerWay = 'typed' | 'copy' | 'waits' | 'elsewhere' | 'elsewhere-waits' | 'unreachable'

const HERE = 'The person is notified and answers here, in this conversation. Make sure your reply asks it, ending with the question on its own line, then stop and wait.'
const OUTSIDE = 'This conversation runs outside Kehikot’s terminal: the person is notified and answers where it runs. Make sure your reply asks it, then stop and wait.'

const ANSWERS: Record<AnswerWay, string> = {
  typed: HERE,
  copy: HERE,
  waits: HERE,
  elsewhere: OUTSIDE,
  'elsewhere-waits': OUTSIDE,
  unreachable: 'It belongs to no place in Kehikot, so the Inbox cannot take the person to it: ask the question in your reply, then stop and wait.',
}

/** A decision the person is notified of: `turn-end`, when this turn ends; otherwise as it stands already. */
export function decisionReply(question: string, told: Standing | 'turn-end', way: AnswerWay): string {
  if (told === 'nowhere') return 'The question could not be put in the Inbox, so the person is not notified. Ask it here, in your reply, then stop and wait.'
  const asked = `“${oneLine(question, LIMITS.ACTIVITY_LABEL)}”`
  const where = {
    'turn-end': `Noted. When this turn ends the person is notified that ${asked} needs their decision.`,
    now: `Noted. The person is notified now that ${asked} needs their decision.`,
    kept: `Noted. ${asked} is kept as a decision the person needs to make. No page of this project is open in Kehikot now, so they are notified once one is.`,
  }[told]
  return `${where} ${ANSWERS[way]}`
}

/**
 * Done, or research, from a conversation whose turns' ends are not heard here. `state`: the Inbox shows
 * the conversation by what it is doing, and that line stands instead of the words said.
 */
export function endReply(kind: TurnKind, told: Standing | 'state'): string {
  if (told === 'nowhere') return 'This conversation has no line in the Inbox for this, so the person is not told.'
  if (told === 'state') return 'Noted. The Inbox shows this conversation by what it is doing, so the person sees there when it stops, and not these words.'
  const said = kind === RESEARCH_COMPLETE_EVENT ? 'The person is told “Research complete” in the Inbox' : 'The Inbox tells the person the work is finished'
  return told === 'now' ? `Noted. ${said} now.` : `Noted. ${said} once a page of this project is open in Kehikot; none is now.`
}
