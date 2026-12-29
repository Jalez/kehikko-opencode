import { sessionRecords } from 'kehikot-agent-kit/record/sessions'
import { ID } from './ids.ts'
import { change, readPlaces } from './recordStorage.ts'

export { currentAt, listedAt, isCleared, isDetached, type NamedPlace } from 'kehikot-agent-kit/record/sessions'
export { PLACE_TOKEN, FILE, WHERE, type PlaceEntry, type SessionEntry, type KeptDecision, type Places, type Result } from './recordModel.ts'
export { readPlaces, readSettings, readRefusedFolders, writeSettings, flushRecord, IGNORE, projectRoot } from './recordStorage.ts'
export type { Settings } from './settings.ts'

export const {
  sessionsAt, recordedIds, attach, rekey, follow, stayDetached,
  passToken, homeOf, placeAt, ownOf, isPlaceless, byToken,
  ignore, born, assign, sighted, tokenFor, detach, rename,
  disconnect, note, markSession, markSessions, readsOnly, startedForSpace,
  recordedFolder,
} = sessionRecords(ID, {
  readPlaces,
  change: (project, edit, durable) => change(project, places => {
    // When Kit replaces a row to refresh its label, carry its provider fields across.
    const before = { ...places.sessions }
    const result = edit(places)
    for (const [id, old] of Object.entries(before)) {
      const current = places.sessions[id]
      if (old.limit && current && current !== old && current.added === old.added && !current.limit) current.limit = old.limit
    }
    return result
  }, durable),
}, { durableViews: true, retireIds: true })
