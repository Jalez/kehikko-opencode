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
 * How an answer from the Inbox gets back to a conversation (`answerWay` in live.ts):
 *
 *  - `typed`: typed into it.
 *  - `copy`: typed into the copy of it that a person opened here beside another process.
 *  - `waits`: the person turned typing messages into sessions off; it waits with its messages.
 *  - `elsewhere`: it runs in a process this module does not run; typed only once it runs here.
 *  - `elsewhere-waits`: that, with typing off.
 *  - `unreachable`: it belongs to no place, so no message reaches it.
 */
export type AnswerWay = 'typed' | 'copy' | 'waits' | 'elsewhere' | 'elsewhere-waits' | 'unreachable'

const OFF = 'the person turned off typing messages into sessions (“Messages wake an idle session”)'

const ANSWERS: Record<AnswerWay, string> = {
  typed: 'Their answer is typed in here when it can be. Stop now and wait for it.',
  copy: 'Their answer is typed into the copy of this conversation that is open in Kehikot’s terminal. Stop now and wait for it.',
  waits: `Their answer is not typed in, because ${OFF}: it waits in this conversation’s messages (read_messages) until they prompt you here. Stop now and wait.`,
  elsewhere:
    'This conversation runs outside Kehikot’s terminal, so their answer cannot be typed in where it runs now: it waits in its messages (read_messages, with your placeToken), '
    + 'and is typed in when the conversation is opened in Kehikot, by the person or, once it is no longer open here, by Kehikot. They may also answer here themselves. Stop now and wait.',
  'elsewhere-waits':
    `This conversation runs outside Kehikot’s terminal and ${OFF}, so their answer is not typed in: it waits in its messages (read_messages, with your placeToken), `
    + 'or they answer here themselves. Stop now and wait.',
  unreachable: 'An answer given in the Inbox cannot reach this conversation, because it belongs to no place in Kehikot: the person answers by writing here. Put the question in your reply too, then stop and wait.',
}

/** A decision the person is shown: `turn-end`, when this turn ends; otherwise as it stands already. */
export function decisionReply(question: string, told: Standing | 'turn-end', way: AnswerWay): string {
  if (told === 'nowhere') return 'The question could not be put in the Inbox, so the person is not told. Ask it here, in your reply, then stop and wait.'
  const asked = `“${oneLine(question, LIMITS.ACTIVITY_LABEL)}”`
  const where = {
    'turn-end': `Noted. When this turn ends the person is shown ${asked} in the Inbox as a decision they need to make.`,
    now: `Noted. ${asked} is in the person’s Inbox now as a decision they need to make.`,
    kept: `Noted. ${asked} is kept as a decision the person needs to make. No page of this project is open in Kehikot now, so it is in their Inbox once one is.`,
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
