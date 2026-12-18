import type { Listing } from '../../doors.ts'
import type { Elsewhere, Notice } from '../../live.ts'
import { projectKey } from 'kehikot-module-protocol'
import { openStep, type OpenStep } from 'kehikot-agent-kit/page/open-step'
import { MOST_VIEWS, standing as kitStanding, noticeLine as kitNoticeLine, type Standing, type View } from 'kehikot-agent-kit/page/places'
import { ago } from 'kehikot-agent-kit/page/conversations'

import { placeKey } from '../../place.ts'
import { placeSpace, type SpaceStep } from '../../spaces.ts'

/**
 * What the page does when the canvas names a place, decided from what the
 * server says is there.
 *
 * ## The rule
 *
 * The container always shows OpenCode itself — its own UI, in a terminal
 * — and never a list of the project's conversations to pick from:
 *
 *   - the place has conversations connected (`view/conversations.ts`) → its
 *     own, at once; with no own, the most recently active one a person put
 *     there — never a run Kehikot started for the space (the agent kit's
 *     `page/open-step`);
 *   - none → a new conversation in the project's folder, after the canvas
 *     has stopped moving (`SETTLE_MS`). The page says above it that nothing
 *     is connected, and how to connect one.
 *
 * Which conversation that new one becomes is never guessed: it is this
 * place's once the person says something in it (it was started here), and
 * any other conversation is this place's once `/kehikot-here` is typed in it.
 *
 * Nothing is remembered as a default. The one thing that is remembered is
 * narrower and is not a default: which session THIS PAGE was showing for a
 * place, for as long as the page's tab lives (`held`, in `app.tsx`). A page
 * that reloads — which the plumbing does by itself when its server restarts —
 * comes back to what was on screen.
 *
 * ## Why this file holds no socket, no emulator and no React
 *
 * As in Terminal's `sessions.ts`: everything here is a pure function of what
 * was said and what is held, so the tests can say "two sessions, so it opens
 * the own one" without a browser or a pty in the room.
 */

export type Step = OpenStep

/**
 * What the place opens: its own conversation, and never another (the agent kit's `openStep`; the place's own now
 * comes before the one last open there, and a run is never opened by itself).
 */
export function decide(listing: Listing, showing: string | null = null): Step {
  return openStep(listing, showing)
}

/**
 * A place as the page holds it, the views it keeps mounted, and a session's state as a mark: the agent kit's
 * (`kehikot-agent-kit/page/places`, `page/conversations`), the same in every agent module, keyed by this
 * module's place key.
 */
export { MOST_VIEWS, type Standing, type View } from 'kehikot-agent-kit/page/places'
export { MARKS, ago, since } from 'kehikot-agent-kit/page/conversations'

/** What the host said, as a place, filed under this module's place key; null when there is nothing to open. */
export const standing = (host: Parameters<typeof kitStanding>[0]) => kitStanding(host, placeKey)

/**
 * What a project is known by on this page: its permanent id when the host sent one, else its folder
 * (`projectKey` in the protocol). The same across a rename of the folder.
 */
export const projectOf = (at: { projectPath: string; projectId?: string | null }): string => projectKey(at)?.key ?? at.projectPath

/** One string for a place across projects: what a view is filed under. The same across a rename of the project's folder. */
export const placeId = (at: { projectPath: string; projectId?: string | null; key: string }): string => `${projectOf(at)}\n${at.key}`

/**
 * The views to point at the project's new folder: those of the same project (by id) still holding
 * the old path. Only the path changes — the view, its socket and its session are kept.
 */
export function relinked(views: readonly View[], at: Pick<Standing, 'projectPath' | 'projectId'> | null): View[] | null {
  if (!at?.projectId) return null
  if (!views.some((one) => one.at.projectId === at.projectId && one.at.projectPath !== at.projectPath)) return null
  return views.map((one) => (one.at.projectId === at.projectId && one.at.projectPath !== at.projectPath ? { ...one, at: { ...one.at, projectPath: at.projectPath } } : one))
}

/**
 * How long a place has to be stood on before a NEW session is started for it.
 * Picking three parts is three places on the way to the fourth, and only the
 * last is wanted. Reopening a session that exists does not wait.
 */
export const SETTLE_MS = 600

/** The views to let go of, least recently shown first, never the one on screen. */
export function surplus(views: readonly View[], shown: number | null, most = MOST_VIEWS): View[] {
  const others = views.filter((view) => view.n !== shown).sort((a, b) => a.shownAt - b.shownAt)
  return others.slice(0, Math.max(0, views.length - most))
}

/** What a session is called where there is room for a few words, short enough to cost nothing. */
export function brief(label: string, most = 28): string {
  const text = label || 'New session'
  return text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text
}


/**
 * A place in a person's words: the space (`space Auth › Login`), the kehikko — whichever of them there
 * are. A notice from an older host has no space, and is said from its epic and parts.
 */
export function placeWords(at: Pick<Notice, 'epic' | 'parts' | 'kehikko'> & { space?: readonly SpaceStep[] }): string {
  const space = at.space?.length || at.epic ? placeSpace({ epic: at.epic, parts: at.parts, space: at.space }) : ''
  return [space, at.kehikko].filter(Boolean).join(' · ')
}

/** A notice as the line a panel draws, in this module's words for a place: the agent kit's (`noticeLine`). */
export const noticeLine = (notice: Parameters<typeof kitNoticeLine>[1], canvasEpic: string | null) => kitNoticeLine(placeWords, notice, canvasEpic)

/* ------------------------------------------------------------------------ *
 * A session that is running somewhere this module did not start it
 * ------------------------------------------------------------------------ */

/** What kind of process has it, in a person's words. The program's own word is kept when it is not one of the two known. */
export function kindWords(there: Pick<Elsewhere, 'kind' | 'called'>): string {
  if (there.kind === 'background') return 'a background session'
  if (there.kind === 'interactive') return 'an OpenCode process in a terminal, an editor or the OpenCode app'
  return there.called ? `a “${there.called}” session` : 'a session of another kind'
}

/** Where it is running and for how long: the kind, the process, the folder, since when — whichever of them the program said. */
export function whereWords(there: Elsewhere, now: number): string {
  return [kindWords(there), there.pid ? `process ${there.pid}` : '', there.cwd ? `in ${there.cwd}` : '', there.since ? `started ${ago(there.since, now)}` : ''].filter(Boolean).join(', ')
}

/**
 * The question, when a session cannot be shown because another process has
 * it open: what is true, and that nothing has been done about it.
 */
export function elsewhereSaid(program: string, label: string, there: Elsewhere | null, now: number): string {
  const which = label ? `“${label}”` : 'This conversation'
  const where = there ? `: ${whereWords(there, now)}` : ''
  return `${which} is already open in another ${program} process on this computer${where}. Nothing has been started here.`
}

/** The two answers, and what each means. Said before the choice is made, not after. */
export const LEAVE = { word: 'Leave it', means: 'Nothing is started here, and the other process is not touched.' }
export const COPY = {
  word: 'Open it here anyway',
  means: 'OpenCode keeps no lock on a conversation, so it opens here too, in a second process beside the other one. Use one of the two at a time.',
}

/** The word for a session that was started without folders on its project's list. */
export const LEFT_OUT = 'folders left out'

/**
 * What a session on screen is, when it is not simply this module's own: the
 * word beside its label in the corner, and the sentence behind it.
 */
export function standingWords(
  how: { background?: Elsewhere; copyOf?: Elsewhere; unchecked?: 'too-old' | 'failed'; leftOut?: string[] } | undefined,
  program: string,
  now: number,
): { word: string; means: string } | null {
  if (how?.background) {
    return { word: 'background', means: `Attached to ${whereWords(how.background, now)}: no second process was started, and Remote Control is where it was. Closing this view leaves the session running.` }
  }
  if (how?.copyOf) {
    return { word: 'also open', means: `Opened here while another ${program} process has it (${whereWords(how.copyOf, now)}). ${COPY.means}` }
  }
  if (how?.unchecked) {
    return {
      word: 'unchecked',
      means:
        how.unchecked === 'too-old'
          ? `Resumed without checking whether it is already open somewhere else: this ${program} cannot be asked. Update it to have that checked.`
          : `Resumed without checking whether it is already open somewhere else: which process holds it could not be asked.`,
    }
  }
  if (how?.leftOut?.length) return { word: LEFT_OUT, means: `Not given to this session: ${how.leftOut.join(' ')}` }
  return null
}

/** What a person answered about a conversation another process has open: the agent kit's rule (`page/answers`). */
export { answerFor, readAnswered, stillAnswered, type Answered } from 'kehikot-agent-kit/page/answers'

/** Where the other process is, in a few words: "in a terminal or an editor (process 80229)". */
function heldWhere(program: string, there: Elsewhere | null): string {
  const process = there?.pid ? ` (process ${there.pid})` : ''
  if (there?.kind === 'interactive') return `in a terminal or an editor${process}`
  return `in another ${program} process${process}`
}

/** The quiet line after "Leave it": where the conversation is, and that nothing was started here. */
export function leftSaid(program: string, label: string, there: Elsewhere | null): string {
  const which = label ? `“${label}”` : 'This conversation'
  return `${which} is open ${heldWhere(program, there)}. Nothing was started here.`
}

/** The two plain actions beside that line. */
export const COPY_HERE = 'Open a copy'
export const NEW_HERE = 'Start a new conversation'
