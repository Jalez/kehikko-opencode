import { sessionClient, type SessionClient, resumeSettings, type ResumeSettings } from 'kehikot-agent-kit/page/session-client'

import type { Listing } from '../doors.ts'
import type { ActivityRow, Metered, Notice, SessionsChanged, Stated } from '../live.ts'

/**
 * This module's own `/api`, as the page calls it. `ask` carries the ticket —
 * on the read as well, since the read says what somebody has been working on
 * (see doors.ts) — and turns every failure into one sentence.
 */
/** What a conversation was told: the last full notes, and each change since (context.ts `Said`). */
export type { Told } from 'kehikot-agent-kit/page/told'

export type Api = SessionClient<Listing, ActivityRow, Metered, Notice, SessionsChanged, Stated> & ResumeSettings

export const api: Api = {
  ...sessionClient<Listing, ActivityRow, Metered, Notice, SessionsChanged, Stated>(),
  ...resumeSettings,
}
