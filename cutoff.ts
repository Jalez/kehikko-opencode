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

export { type CutKind, type CutOff, PERSON_FRAME, cutOffs, movedOn, lastPrompt, midTurn, cutOffWords } from 'kehikot-agent-kit/record/cutoff'
