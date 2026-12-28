import type { UsageLimit } from 'kehikot-agent-kit/run/usage-limits'
import { limitKept } from './usage.ts'
declare module 'kehikot-agent-kit/record/model' {
  interface SessionEntry { limit?: UsageLimit }
}
import { ID } from './ids.ts'
import { recordModel, type Places as RecordPlaces, type SessionEntry as Session } from 'kehikot-agent-kit/record/model'
import type { CutKind } from './cutoff.ts'

export { besideOf, FILE, NO_PROJECT, PLACE_TOKEN, type KeptDecision, type PlaceEntry, type Result } from 'kehikot-agent-kit/record/model'
export type Places = RecordPlaces<CutKind>
export type SessionEntry = Session<CutKind>

export const { empty, tidy, WHERE } = recordModel<CutKind>(ID, {
  extraFields: (entry): Partial<SessionEntry> => {
    const limit = limitKept((entry as { limit?: unknown }).limit)
    return limit ? { limit } : {}
  },
  kinds: ['turn', 'ended', 'stopped', 'failed'],
  legacyDecision: decision => ({ ...decision, choices: decision.choices ?? [] }),
})
