import { TurnRecorder, type TurnRecorderOptions } from 'kehikot-agent-kit/record/turns'
import { askHost, hostPlace } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'

/**
 * A conversation started for a step adds each of its turns to that step's record (protocol 2.124.0,
 * `record.add`), the same way in every agent module (`kehikot-agent-kit/record/turns`): the person's
 * words as a `said` row where this module can read them from its program's own record, and what the
 * agent's turn came to as a `did` row, from the turn's end this module already says in the Inbox. One
 * summary line each, never a transcript or a tool's output; throttled, so a burst is one row per turn.
 *
 * The step is what the HOST's place answer says for the conversation's token (`hostPlace`, from its own
 * record of the start); the row goes with that token, so the host adds it only to that step. An older
 * host that does not answer `record.add` is not told anything and nothing fails.
 */
export function stepRecorder(options: { env?: Record<string, string | undefined>; fetch?: typeof fetch } & Partial<Pick<TurnRecorderOptions, 'now' | 'gapMs' | 'later' | 'cancel'>> = {}): TurnRecorder {
  const { env, fetch, ...rest } = options
  return new TurnRecorder({
    ...rest,
    placeOf: async (token) => {
      const place = await hostPlace(token, { ...(env ? { env } : {}), ...(fetch ? { fetch } : {}) })
      return place ? { project: place.project, step: place.step ?? null } : null
    },
    add: (project, params) => askHost('record.add', params, { module: ID, project, ...(env ? { env } : {}), ...(fetch ? { fetch } : {}) }),
  })
}
