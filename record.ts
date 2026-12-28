import { pendingDecisions, readDecisions } from 'kehikot-agent-kit/run/decisions'
import { ambiguousHome, attachedIds, assertAvailable, AttachmentConflict } from 'kehikot-agent-kit/record/belong'
import { type SpaceStep } from './spaces.ts'
import { currentAt, listedAt } from 'kehikot-agent-kit/record/reads'
import { restartOf } from 'kehikot-agent-kit/record/restart'
import { isCleared } from 'kehikot-agent-kit/record/runs'
import { belonging, isDetached, type BornAbout, type AssignOptions } from 'kehikot-agent-kit/record/belong'
import { isKehikkoKey, placeKey, readPlaceKey, type Place } from './place.ts'
import { type NamedPlace } from 'kehikot-agent-kit/run/place'
import { type Places, type Result, besideOf, PLACE_TOKEN, type SessionEntry } from './recordModel.ts'
import { change, readPlaces } from './recordStorage.ts'
export { PLACE_TOKEN, FILE, WHERE, type PlaceEntry, type SessionEntry, type KeptDecision, type Places, type Result } from './recordModel.ts'
export { readPlaces, readSettings, readRefusedFolders, writeSettings, flushRecord, IGNORE, projectRoot } from './recordStorage.ts'

export type { Settings } from './settings.ts'

/* Which places list a conversation, and which last opened it: indexed once per version of the record. */
export { currentAt, listedAt }
export type { NamedPlace } from 'kehikot-agent-kit/run/place'

/** The sessions recorded for one place, in the order they were added. */
export function sessionsAt(places: Places, key: string): string[] {
  return Object.hasOwn(places.places, key) ? [...(places.places[key]?.sessions ?? [])] : []
}

/**
 * Every session id the record names, at any place or in its list of sessions.
 * What is looked for outside the project's own folder when the project was
 * renamed (`sessions` in program.ts).
 */
export function recordedIds(places: Places): string[] {
  return [...new Set([...Object.keys(places.sessions), ...Object.values(places.places).flatMap((place) => place?.sessions ?? [])])]
}

/**
 * Record that a session belongs to a place. Adding one that is already there
 * changes nothing but the names beside the key, which are brought up to date.
 */
export function attach(
  projectPath: string | null | undefined,
  place: NamedPlace,
  id: string,
  about: { label?: string; lastActive?: number } = {},
  now = Date.now(),
): Result<Places> {
  return change(projectPath, (places) => {
    if (isDetached(places, id)) return false
    assertAvailable(places, placeKey(place), id)
    /* What was opened here last is what opens here next. Viewing a conversation here does not make it the
       place's own: that is a person's say (`assign`). */
    kit.listAt(places, place, id)
    describe(places, id, about, now)
  })
}

/**
 * Bringing an older file across to a kehikko's key — a step a page asked for once a host sent keys. Since
 * protocol 2.133.0 a place is filed by its space and an older entry is folded into its space's when the file
 * is read (`fold`), so it moves nothing and writes nothing; it still refuses what is not a key. `moved` is 0.
 */
export function rekey(
  projectPath: string | null | undefined,
  kehikko: { key: string; name: string; id?: number },
): Result<{ moved: number }> {
  if (!isKehikkoKey(kehikko.key)) return { ok: false, error: 'That is not a kehikko’s key.' }
  /* Looked at first without making a folder: most projects have nothing to move. */
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  /* Since protocol 2.133.0 a place is filed by its space: an entry under a row number is folded into its space's
     when read (`fold`), so there is nothing left for this step to move. The door stays for pages that still ask. */
  return { ok: true, value: { moved: 0 } }
}

/**
 * A conversation that OpenCode carried on under a new id: wherever `from`
 * is listed, `to` takes its place — in the same position, and as the place's
 * current one where `from` was. `from` was a step behind the conversation and
 * opening it again would start another copy of an old point in it, so it is
 * not kept beside `to`. Its entry in `sessions` stays, as every entry does.
 */
export function follow(projectPath: string | null | undefined, from: string, to: string, about: { label?: string; lastActive?: number } = {}): Result<Places> {
  if (from === to) return readPlaces(projectPath)
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  if (!Object.values(read.value.places).some((entry) => entry.sessions.includes(from))) {
    /* Disconnected: listed nowhere, and the conversation goes on disconnected under `to`. */
    return isDetached(read.value, from) ? stayDetached(projectPath, from, to) : read
  }
  return change(projectPath, (places) => {
    if (isDetached(places, from) || isDetached(places, to) || ambiguousHome(places, from) || ambiguousHome(places, to)) throw new AttachmentConflict()
    const source = homeOf(places, from)
    const target = homeOf(places, to)
    if (target && source !== target) throw new AttachmentConflict()
    if (source) assertAvailable(places, source, from)
    let moved = false
    for (const entry of Object.values(places.places)) {
      if (!entry.sessions.includes(from)) continue
      moved = true
      entry.sessions = [...new Set(entry.sessions.map((one) => (one === from ? to : one)))]
      if (entry.current === from) entry.current = to
      if (entry.own === from) entry.own = to
    }
    if (!moved) return false
    const was = Object.hasOwn(places.sessions, from) ? places.sessions[from] : undefined
    describe(places, to, { label: about.label || was?.label, lastActive: about.lastActive })
    /* The conversation goes on under `to`: where it belongs and its token go with it. */
    const now = places.sessions[to]!
    if (source) now.home = source
    if (was) delete was.home
    if (was?.token && !now.token) now.token = was.token
    if (was?.step && !now.step) now.step = was.step
    /* A copy of a conversation that only read still only reads (protocol 2.126.0). */
    if (was?.prepare) now.prepare = true
    /* And one started for a space is still that space's run. */
    if (was?.task) now.task = true
    if (was?.title && !now.title) now.title = was.title
    /* It goes on in the folder it ran in. */
    if (was?.folder && !now.folder) now.folder = was.folder
    /* Its question too: asked by the conversation, not by the step behind it. */
    if (was && (was.decision || was.decisions)) {
      const decisions = [...(was.decisions ?? pendingDecisions(was)), ...(now.decisions ?? pendingDecisions(now))]
      delete now.decision
      Object.assign(now, readDecisions({ decisions }))
      delete was.decision
      delete was.decisions
    }
    /* One token, one conversation: the step behind it gives it up. */
    if (was?.token) delete was.token
  }, true)
}

/**
 * A disconnected conversation that goes on under a new id (carried on, `/clear`, `/resume`) stays
 * disconnected: `to` is marked as `from` was, unless somebody already said where `to` belongs.
 * Nothing is written when `from` is not disconnected.
 */
export function stayDetached(projectPath: string | null | undefined, from: string, to: string): Result<Places> {
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  if (from === to || !isDetached(read.value, from)) return read
  const had = Object.hasOwn(read.value.sessions, to) ? read.value.sessions[to] : undefined
  if (homeOf(read.value, to) || ambiguousHome(read.value, to)) return { ok: false, error: new AttachmentConflict().message }
  if (had?.detached) return read
  return change(projectPath, (places) => {
    const was = places.sessions[from]!
    describe(places, to, { label: was.label })
    places.sessions[to]!.detached = was.detached
    if (was.token && !places.sessions[to]!.token) {
      places.sessions[to]!.token = was.token
      delete was.token
    }
  }, true)
}

/**
 * The token goes with the process: a conversation switched to under a running one (`/clear`, `/resume` of
 * another) takes the token of the one it left, unless it has its own, so the place a token names after the
 * run ends is the conversation it ran last — the one its Inbox items named. One token, one conversation:
 * `from` gives it up. Carried on (`follow`) and disconnected (`stayDetached`) hand it over the same way.
 * Nothing is written when there is nothing to hand.
 */
export function passToken(projectPath: string | null | undefined, from: string, to: string): Result<Places> {
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  const sessions = read.value.sessions
  const was = Object.hasOwn(sessions, from) ? sessions[from] : undefined
  const now = Object.hasOwn(sessions, to) ? sessions[to] : undefined
  if (from === to || !was?.token || !now || now.token) return read
  return change(projectPath, (places) => {
    // A terminal switch alone never authorizes transfer between attached chats.
    if (homeOf(places, from) || homeOf(places, to) || ambiguousHome(places, from) || ambiguousHome(places, to)) throw new AttachmentConflict()
    places.sessions[to]!.token = places.sessions[from]!.token
    delete places.sessions[from]!.token
  }, true)
}

/* ------------------------------------------------------------------------ *
 * Where a conversation belongs, and a place's own
 * ------------------------------------------------------------------------ */

/**
 * The place a conversation belongs to, as the record says — or null. A file
 * written before `home` existed says it too, when it can be read as a fact:
 * the only place that lists the conversation. Multiple listings without a home
 * carry no authority, regardless of which was last open.
 * One a person disconnected (`detached`) and nobody assigned since belongs
 * nowhere: no listing is read for it.
 */
export function homeOf(places: Places, id: string): string | null {
  const entry = Object.hasOwn(places.sessions, id) ? places.sessions[id] : undefined
  const said = entry?.home
  if (said && Object.hasOwn(places.places, said)) return said
  /* A person took it off its place: it belongs nowhere, whatever an older listing still says. */
  if (entry?.detached) return null
  /* A task started with no place is listed, never filed: its listing is not read as its home (Jalez/kehikko#827). */
  if (isPlaceless(places, id)) return null
  /* The places that list it, from the record's index (`listedAt`): never a scan of every place for every conversation. */
  const listing = listedAt(places, id)
  return listing.length === 1 ? listing[0]! : null
}

/**
 * The place a key names, with its kehikko: off an older key, else the one written beside the space's entry —
 * the kehikko it was last on, what a host and an agent are still told (protocol 2.133.0 files by the space).
 * Null for anything that is not a key.
 */
export function placeAt(places: Places | null | undefined, key: string): (Omit<Place, 'space'> & { space: SpaceStep[] }) | null {
  const place = readPlaceKey(key)
  if (!place) return null
  if (place.kehikko !== null) return place
  const entry = places && Object.hasOwn(places.places, key) ? places.places[key] : undefined
  return { ...place, kehikko: besideOf(entry?.kehikko) }
}

/**
 * Only an unambiguous attachment can own a space. Never a task that
 * was started with no place and is only listed here (no `home` written, Jalez/kehikko#827).
 */
export function ownOf(places: Places, key: string): string | null {
  const attached = attachedIds(places, key)
  return attached.length === 1 ? attached[0]! : null
}

/**
 * A task Kehikot started with no place (Jalez/kehikko#827): recorded as a task, with no home and not disconnected.
 * It is listed where it was opened and belongs nowhere until a person says (`assign`). A task started at a place
 * is born with its home, so only one started with none reads so.
 */
export function isPlaceless(places: Places, id: string): boolean {
  const entry = Object.hasOwn(places.sessions, id) ? places.sessions[id] : undefined
  return Boolean(entry?.task && !entry.home && !entry.detached)
}

/** The conversation a token was given to, and where it belongs. Null for a token the record does not hold. */
export function byToken(places: Places, token: string): { id: string; home: string | null } | null {
  if (!PLACE_TOKEN.test(token)) return null
  for (const [id, entry] of Object.entries(places.sessions)) if (entry.token === token) return { id, home: homeOf(places, id) }
  return null
}

/**
 * A person's say: this conversation is not a Kehikot one. Recorded on its
 * entry (`ignored`), so it stays out of every list and every Inbox count
 * through restarts, and a later report of it changes nothing. Refused for one
 * that belongs to a place: that is undone by taking it off the place.
 */
export function ignore(projectPath: string | null | undefined, id: string, now = Date.now()): Result<Places> {
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  const home = homeOf(read.value, id)
  if (home) return { ok: false, error: 'That conversation belongs to a place already; take it off that place instead.' }
  if (Object.hasOwn(read.value.sessions, id) && read.value.sessions[id]!.ignored) return read
  return change(projectPath, (places) => {
    describe(places, id, {}, now)
    places.sessions[id]!.ignored = { at: new Date(now).toISOString() }
  })
}

/**
 * A conversation STARTED at a place: it belongs there from the first moment,
 * it is the place's own when the place had none, and it keeps its token.
 */
export function born(
  projectPath: string | null | undefined,
  place: NamedPlace,
  id: string,
  token: string | null,
  about: BornAbout = {},
  now = Date.now(),
): Result<Places> {
  return change(projectPath, (places) => kit.born(places, place, id, token, about, now), true)
}

/**
 * A person's say: this conversation belongs to this place — by assigning one
 * that belonged nowhere, or by "Make this the kehikko's own". `own: true`
 * also makes it the place's own conversation. Written as asked; the place it
 * belonged to before keeps it in its list.
 */
export function assign(
  projectPath: string | null | undefined,
  place: NamedPlace,
  id: string,
  options: AssignOptions = {},
  now = Date.now(),
): Result<Places> {
  return change(projectPath, (places) => kit.assign(places, place, id, options, now), true)
}

/** A conversation this module did not start, reported by OpenCode: listed as not yet assigned until somebody says. */
export function sighted(projectPath: string | null | undefined, id: string, via: 'hook' | 'agents', now = Date.now(), label = ''): Result<Places> {
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  const had = Object.hasOwn(read.value.sessions, id) ? read.value.sessions[id] : undefined
  if (had?.seen || had?.ignored || homeOf(read.value, id)) return read
  return change(projectPath, (places) => {
    describe(places, id, { label }, now)
    places.sessions[id]!.seen = { via, at: new Date(now).toISOString() }
  })
}

/** Give a recorded conversation its token, when it has none. The token it has, either way. */
export function tokenFor(projectPath: string | null | undefined, id: string, fresh: () => string): string | null {
  const read = readPlaces(projectPath)
  if (!read.ok) return null
  const had = Object.hasOwn(read.value.sessions, id) ? read.value.sessions[id]?.token : undefined
  if (had) return had
  if (!Object.hasOwn(read.value.sessions, id)) return null
  const token = fresh()
  const written = change(projectPath, (places) => {
    places.sessions[id]!.token = token
  })
  return written.ok ? token : null
}

/**
 * A person's say: this conversation is disconnected from its kehikko (the container's "Disconnect",
 * `/kehikot-here off`). It is taken off EVERY place's list — an older listing would otherwise be
 * read as its home (`homeOf`) — and marked `detached`, so that nothing files it anywhere again on
 * its own: not a reopen (`remember` in live.ts), not a live run (the doors' list), not a new id
 * (`follow`, `moveTo`). Only an explicit `assign` clears the mark. The session itself, and its
 * entry here, are kept.
 */
export function detach(projectPath: string | null | undefined, key: string, id: string): Result<Places> {
  if (!readPlaceKey(key)) return { ok: false, error: 'That is not a place this module wrote.' }
  return disconnect(projectPath, id, Date.now(), key)
}

/** What `detach` does, for a conversation whatever place it is on: off every list, no home, `detached`. */
export function disconnect(projectPath: string | null | undefined, id: string, now = Date.now(), expectedHome?: string): Result<Places> {
  return change(projectPath, (places) => {
    if (expectedHome !== undefined && (homeOf(places, id) !== expectedHome || !attachedIds(places, expectedHome).includes(id))) {
      throw new AttachmentConflict()
    }
    for (const entry of Object.values(places.places)) {
      entry.sessions = entry.sessions.filter((one) => one !== id)
      if (entry.current === id) delete entry.current
      if (entry.own === id) delete entry.own
    }
    describe(places, id, {}, now)
    const session = places.sessions[id]!
    delete session.home
    session.detached = new Date(now).toISOString()
  }, true)
}

/** Whether a person disconnected this conversation and nobody has assigned it since (the kit's). */
export { isDetached }

/** Whether a run left its place's list once it ended done, and is not working again (the agent kit's). */
export { isCleared }

/**
 * Bring what is known about a recorded session up to date. Does nothing —
 * and writes nothing — for a session no place lists, or when nothing differs.
 */
export function note(
  projectPath: string | null | undefined,
  id: string,
  about: { label?: string; lastActive?: number },
): Result<Places> {
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  const was = Object.hasOwn(read.value.sessions, id) ? read.value.sessions[id] : undefined
  if (!was) return read
  const label = about.label || was.label
  const lastActive = about.lastActive ? new Date(about.lastActive).toISOString() : was.lastActive
  if (label === was.label && lastActive === was.lastActive) return read
  return change(projectPath, (places) => describe(places, id, about))
}

/** Where a conversation belongs (the kit's `born`, `assign`, `listAt`), over this record's places and `describe`. */
const kit = belonging<Places>({ placeKey, describe: (places, id, about, now) => describe(places, id, about, now) })

function describe(places: Places, id: string, about: { label?: string; lastActive?: number }, now = Date.now()): void {
  const was = Object.hasOwn(places.sessions, id) ? places.sessions[id] : undefined
  places.sessions[id] = {
    added: was?.added ?? new Date(now).toISOString(),
    label: about.label || was?.label || '',
    lastActive: about.lastActive ? new Date(about.lastActive).toISOString() : (was?.lastActive ?? null),
    ...(was?.home ? { home: was.home } : {}),
    ...(was?.token ? { token: was.token } : {}),
    ...(was?.seen ? { seen: was.seen } : {}),
    ...(was?.ignored ? { ignored: was.ignored } : {}),
    ...(was?.detached ? { detached: was.detached } : {}),
    ...(was?.background ? { background: was.background } : {}),
    ...(was?.working ? { working: was.working } : {}),
    ...(was?.looked ? { looked: was.looked } : {}),
    ...restartOf(was),
    ...(was?.stated ? { stated: was.stated } : {}),
    ...(was?.limit ? { limit: was.limit } : {}),
    ...(was?.resumed ? { resumed: was.resumed } : {}),
    ...(was?.cutOff ? { cutOff: was.cutOff } : {}),
    ...readDecisions(was),
    ...(was?.step ? { step: was.step } : {}),
    ...(was?.prepare ? { prepare: true as const } : {}),
    ...(was?.task ? { task: true as const } : {}),
    ...(was?.title ? { title: was.title } : {}),
    ...(was?.folder ? { folder: was.folder } : {}),
  }
}

/**
 * Change what is kept about one recorded session — its background, working, resumed and cut-off
 * marks — and write only when `edit` says it changed something. Nothing for a session the record
 * does not hold.
 */
export function markSession(projectPath: string | null | undefined, id: string, edit: (entry: SessionEntry) => boolean): Result<Places> {
  const read = readPlaces(projectPath)
  if (!read.ok) return read
  if (!Object.hasOwn(read.value.sessions, id)) return read
  /* Asked of a copy first, so that a change of nothing writes nothing. */
  const trial = structuredClone(read.value.sessions[id]!)
  if (!edit(trial)) return read
  return change(projectPath, (places) => {
    if (!Object.hasOwn(places.sessions, id)) return false
    return edit(places.sessions[id]!)
  })
}

/** `markSession` for several sessions at once: one write for all of them. */
export function markSessions(projectPath: string | null | undefined, edits: ReadonlyMap<string, (entry: SessionEntry) => boolean>): Result<Places> {
  if (edits.size === 0) return readPlaces(projectPath)
  return change(projectPath, (places) => {
    let changed = false
    for (const [id, edit] of edits) if (Object.hasOwn(places.sessions, id) && edit(places.sessions[id]!)) changed = true
    return changed
  })
}

/** Protocol 2.126.0: whether the record says this conversation only reads. False for one it does not hold, or cannot read. */
export function readsOnly(projectPath: string, id: string | null | undefined): boolean {
  if (!id) return false
  const read = readPlaces(projectPath)
  return read.ok && Object.hasOwn(read.value.sessions, id) && read.value.sessions[id]!.prepare === true
}

/** Whether the record says Kehikot started this conversation for a space (`task`). False for one it does not hold, or cannot read. */
export function startedForSpace(projectPath: string, id: string | null | undefined): boolean {
  if (!id) return false
  const read = readPlaces(projectPath)
  return read.ok && Object.hasOwn(read.value.sessions, id) && read.value.sessions[id]!.task === true
}

/**
 * The folder a recorded conversation was started in (`folder`, the kit's `folderOf`), or null: one started in the
 * project, or before a module took a folder. What the kit's `inFolders` asks of each conversation.
 */
export function recordedFolder(projectPath: string | null | undefined, id: string): string | null {
  const read = readPlaces(projectPath)
  if (!read.ok || !Object.hasOwn(read.value.sessions, id)) return null
  return read.value.sessions[id]!.folder ?? null
}
