import { projectKey } from 'kehikot-module-protocol'
import type { Elsewhere } from '../../live.ts'
import { elsewhereWords, processKind, unlockedCopy } from 'kehikot-agent-kit/page/places'
export { openStep as decide, type OpenStep as Step } from 'kehikot-agent-kit/page/open-step'
import { placeRules, LEFT_OUT, standingWords as kitStandingWords, type OpenedHow } from 'kehikot-agent-kit/page/places'

import { placeKey } from '../../place.ts'
import { placeSpace } from '../../spaces.ts'

export { MOST_VIEWS, type Standing, type View } from 'kehikot-agent-kit/page/places'
export { MARKS, ago, since } from 'kehikot-agent-kit/page/conversations'

export { relinked, SETTLE_MS, surplus, brief, leftSaid, COPY_HERE, NEW_HERE, LEAVE, LEFT_OUT } from 'kehikot-agent-kit/page/places'
export const { projectOf, placeId, standing, placeWords, noticeLine } = placeRules(projectKey, placeKey, placeSpace)

export const kindWords = processKind('an OpenCode process in a terminal, an editor or the OpenCode app')

export const { whereWords, elsewhereSaid } = elsewhereWords(kindWords, 'Nothing has been started here.')

/** The two answers, and what each means. Said before the choice is made, not after. */
export const COPY = unlockedCopy('OpenCode')


/**
 * What a session on screen is, when it is not simply this module's own: the
 * word beside its label in the corner, and the sentence behind it.
 */
export const standingWords = (how: OpenedHow<Elsewhere> | undefined, program: string, now: number) =>
  kitStandingWords(how, program, now, { where: whereWords, copyMeans: COPY.means, leftOut: LEFT_OUT })

/** What a person answered about a conversation another process has open: the agent kit's rule (`page/answers`). */
export { answerFor, readAnswered, stillAnswered, type Answered } from 'kehikot-agent-kit/page/answers'
