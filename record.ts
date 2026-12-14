import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

import { KEHIKOT_DIR, kehikotDir, messageChoicesSchema, moduleDir, moduleFile, taskStepSchema, within } from 'kehikot-module-protocol'

import type { CutOff } from './cutoff.ts'
import { DEFAULTS, settingsOf, type Settings } from './settings.ts'
import { refusedFolders } from './folders.ts'
export type { Settings } from './settings.ts'
import { ID } from './manifest.ts'
import type { SpaceStep } from './spaces.ts'
import { folderOf } from 'kehikot-agent-kit/serve/folder'
import { foldPlaces, letGoOf, writtenPlaces } from 'kehikot-agent-kit/record/places'
import { HeldWrites, writeWhenChanged, type TextFiles } from 'kehikot-agent-kit/record/quiet'
import { RecordReads, currentAt, listedAt } from 'kehikot-agent-kit/record/reads'

/* Which places list a conversation, and which last opened it: indexed once per version of the record. */
export { currentAt, listedAt }
import { restartOf } from 'kehikot-agent-kit/record/restart'

import { isKehikkoKey, placeKey, readPlaceKey, sortedParts, spaceKeyOf, type Place } from './place.ts'
import type { NamedPlace } from 'kehikot-agent-kit/run/place'
export type { NamedPlace } from 'kehikot-agent-kit/run/place'

/** A place token's spelling (protocol 2.4.0, `PLACE_TOKEN`). Written out here until the protocol pin moves. */
export const PLACE_TOKEN = /^[A-Za-z0-9_-]{22,64}$/

/**
 * Which session belongs to which place, kept inside the project it is about:
 * `<project>/.kehikot/opencode/places.json`.
 *
 *     {
 *       "version": 1,
 *       "places": {
 *         "thesis/methods:kehikot.opencode": {
 *           "epic": "thesis",
 *           "parts": ["methods", "results"],
 *           "kehikko": { "key": "4072c9e5", "id": 3, "name": "writing" },
 *           "sessions": ["6f0c…", "a41e…"],
 *           "current": "a41e…"
 *         }
 *       },
 *       "sessions": {
 *         "6f0c…": { "added": "2026-10-12T14:03:11.000Z", "label": "tighten the methods…", "lastActive": "2026-10-12T15:40:02.000Z" }
 *       }
 *     }
 *
 * ## What is in it, and why each thing
 *
 * - **The key** is `placeKey`: the space's instance key (protocol 2.133.0,
 *   `billing/sign-in:kehikot.opencode`, `:kehikot.opencode` for the root), at any
 *   depth, never the kehikko. It is what is looked up.
 * - **The names beside it** (`epic`, `parts`, the kehikko it was last on, by
 *   key or row number, and its `name`) are for a person reading the file, for
 *   the list an agent is given and for what a conversation is told of its
 *   place. Never compared.
 * - **A session's `label` and `lastActive`** are what OpenCode's own record
 *   said the last time this module looked, so the list can be drawn from this
 *   file alone — for a session whose transcript has since been cleaned away,
 *   and for an agent asking through the MCP door.
 *
 * A session may be listed under several places: attaching one to a second
 * place does not take it from the first.
 *
 * ## What is NOT in it
 *
 * A session that does not exist. An id is written here once the program has a
 * record for it and not before — a session that was opened, shown a sign-in
 * screen, and closed again was never a session, and a record of it would be a
 * row that can never be resumed. Until then it is held in memory by `live.ts`.
 * And nothing of a transcript beyond the one line used as a label.
 *
 * ## A part or a kehikko that is deleted
 *
 * Its key can no longer be reached, because the host will never name that
 * combination again. Nothing is deleted on that account: the entry stays in
 * the file, readable, and its sessions stay in OpenCode's own records for
 * the folder — which is where "attach an existing session" lists them from,
 * for every other place in the project. A rename changes nothing at all, since
 * a rename does not change a key.
 *
 * ## A place is its space's, and files written before
 *
 * A conversation is the space's, not the kehikko's (protocol 2.133.0): a space
 * that swaps its kehikko finds the same conversations, its own and the one last
 * open, at every depth of the space tree. Older releases filed a place under its
 * epic, its parts and its kehikko (`epic=a;parts=b;kehikko=3`, `…;kehikko=key:4072c9e5`,
 * `…;kehikko=-`). Those entries are found lazily (`foldPlaces`, the agent kit's): read, every
 * older entry of a space with no entry of its own makes one — the sessions of
 * all of them, the most recently active entry's first, its current and own
 * conversation kept. The older entries stay in the file untouched (`filed`),
 * written back beside the space's, so nothing is lost and an older release
 * still reads them. Once the space has its own entry they are not folded again.
 *
 * ## What travels with the project, and what does not
 *
 * This file is in the project, and the sessions it names are not: a session
 * is a transcript in OpenCode's own folder on the computer where it ran.
 * On another computer — or on this one, after OpenCode has cleaned an old
 * transcript away — the file names a session there is no record of. Such an
 * id is never removed here on that account (the other computer still has
 * it), and never started: `doors.ts` marks it `missing`, the list shows it
 * muted, and `live.ts` refuses to open it rather than start a new
 * conversation under an old one's id.
 *
 * Because it means so little elsewhere, and holds the first line of what
 * somebody asked, the file is NOT shared by default: the first write puts a
 * `.gitignore` beside it naming it, the way the host does for its tracker
 * reading in its own folder (`.kehikot/host/`, `.kehikot/kehikko/` before protocol 2.2.0). Written only when there is none, so a
 * person who empties it to share the file is not overruled.
 *
 * ## One writer at a time, with nothing awaited in the middle
 *
 * Every change is read-modify-write, and every one of them is synchronous
 * from the read to the rename. That is the whole of the locking: this server
 * is one process on one thread, so two writes cannot interleave unless one of
 * them yields between reading the file and writing it back — and a write that
 * did would put back a copy missing whatever the other had added. So nothing
 * here is `async`, and the test that fires many writes at once is the one to
 * keep green if that ever changes.
 *
 * There is no default project. With no `projectPath` every read is empty and
 * every write refused: a guessed folder is one where work is written and
 * never seen again. Both sides are realpath'd before the containment check,
 * so a `.kehikot` that is a symlink out of the project is refused rather than
 * followed.
 */
export const FILE = 'places'
export const WHERE = `<project>/${KEHIKOT_DIR}/opencode/${FILE}.json`

export interface PlaceEntry {
  epic: string | null
  parts: string[]
  /**
   * The kehikko, as a person reads it. With a `key`, that is what the place is
   * filed under and `id` is only the row number a host last called it by.
   * Without one, the place is filed under `id` (an older host).
   */
  kehikko: { key?: string; id?: number; name: string } | null
  sessions: string[]
  /**
   * The session last open at this place: the one a person last chose, opened
   * or carried the conversation on in. Opened directly the next time, however
   * many others the place lists. One of `sessions`, or absent.
   */
  current?: string
  /**
   * The conversation that is this place's OWN: the one its frame names as
   * its own and goes back to. Set when the first conversation is started here,
   * and by a person's "Make this the kehikko's own". Viewing another one here
   * does not change it. One of `sessions`, or absent.
   */
  own?: string
}

export interface SessionEntry {
  /** When this module first recorded it. */
  added: string
  label: string
  lastActive: string | null
  /**
   * The place this conversation BELONGS to (a `placeKey`): what an agent in it
   * is told its place is (`my_place`). Written when it is started at a place,
   * when a person assigns or attaches it to one, and by "Make this the
   * kehikko's own" — never by merely viewing it somewhere. Absent: not yet
   * assigned.
   */
  home?: string
  /**
   * The token its sessions carry on every Kehikot door (protocol 2.4.0,
   * `PLACE_PARAM`): what a door hands back to find this record. Random, kept
   * with the conversation, carried on when OpenCode continues it under a
   * new id.
   */
  token?: string
  /**
   * How this module learnt of a conversation it did not start: OpenCode's
   * SessionStart hook (`hook`), or the program's list of what is running (`agents`). With no
   * `home`, it is listed as not yet assigned.
   */
  seen?: { via: 'hook' | 'agents'; at: string }
  /**
   * A person's say that this conversation is NOT a Kehikot one — a background
   * job, an agent's own run, something started for the computer and not for a
   * kehikko. Kept like an assignment, so it is never listed or asked about
   * again; assigning it later takes it back.
   */
  ignored?: { at: string }
  /**
   * When a person last took it off the place it belonged to (`detach`): from then on it belongs
   * where a person says, and this module never files it anywhere on its own again
   * (`autoFile` in context.ts). Cleared when a person assigns it.
   */
  detached?: string
  /**
   * Started or woken in the background by this module (the Claude module's; never for OpenCode): its saved options — the
   * name, the plugin folder and the doors file — are this module's, so it is woken with none
   * given (a flag would carry it on as a copy). See "The background" in program.ts.
   */
  background?: true
  /**
   * Since when this module has seen it working, while it still is: cleared when its turn ends,
   * when it stops for the person, and when a person ends it here. Still set at the next start of
   * this module and not running: a restart cut it off mid-turn (see `recover` in live.ts).
   */
  working?: string
  /**
   * When a person had it on screen while it was waiting for them: that question is not news, here or
   * after a restart (`needsYou` in live.ts). Cleared when it is next seen working or finished.
   */
  looked?: string
  /**
   * The state this module last saw it in, and since when (ms). What its Inbox item's `since` is
   * kept from, here and after a restart: the same state said again is the same item, never news
   * (`entered` in live.ts). Replaced when it moves to another state.
   */
  stated?: { state: 'working' | 'needs-you' | 'finished'; since: number }
  /** When this module last woke it after a restart had cut it off; `told` once the person has had it on screen. */
  resumed?: { at: string; told?: boolean }
  /**
   * Its background tasks that were cut off or failed, as its transcript says (cutoff.ts): read up
   * to `through` (ms), so each is said once; `open` until the person moves the conversation on.
   */
  cutOff?: { through: number; open: CutOff[] }
  /**
   * The decision its agent asked the person for and they have not answered: what its Inbox item is
   * made of (`recordRows` in live.ts), kept while the conversation is put away and after a restart.
   * `at` is the item's `since`: a dismissed one stays dismissed. Gone once the person answers.
   */
  decision?: KeptDecision
  /**
   * The step of a plan it was started for (`agent.tasks`'s `start`, protocol 2.117.0), as the host wrote it:
   * what `/api/kehikot/place` says beside its place (protocol 2.124.0), a hint the host checks against its
   * own record of the start. Written once, when the task's conversation is first recorded.
   */
  step?: { module: string; epic: string; id: string }
  /**
   * A restart cut it off mid-turn and the person's setting says to carry on: the next time its place
   * is opened it is resumed with this module's one sentence (`RESUME_LINE`), once.
   */
  resumeLine?: true
  /** Seen working or finishing at least once: it has had a turn, so a question from it is a real one, after a restart too (the kit's restart state). */
  turned?: true
  /** It only reads (`agent.tasks`' `start { prepare: true }`, protocol 2.126.0): every start and resume of it is held to reading. Never taken away. */
  prepare?: true
  /**
   * Kehikot started it for a space (`agent.tasks`'s `start`): every start and resume of it is run with the permissions
   * the person chose for those ("Permission mode for runs that spaces start", `spaceRunPermission` in settings.ts),
   * unless it only reads. Written once, when the task starts; a conversation the person opened never has it.
   */
  task?: true
  /**
   * The title the host started it with (`agent.tasks`'s `start { title }`): its label while its program
   * calls it by its first prompt, the brief, after a restart too (`titled` in live.ts). Written once, when it is born.
   */
  title?: string
  /**
   * The folder it was started in (protocol 2.117.0, `agent.tasks`'s `start { folder }`): the space's worktree, by its
   * real path. Every lookup and every resume of it is in this folder (the kit's `serve/folder`); absent, the project's.
   * Written once, when it is born.
   */
  folder?: string
}

/** A question as it is kept: when it was asked, its whole text and its choices. */
export interface KeptDecision {
  at: number
  text: string
  choices: string[]
}

export interface Places {
  version: 1
  places: Record<string, PlaceEntry>
  sessions: Record<string, SessionEntry>
  /**
   * Entries filed under an older key (epic, parts and kehikko), by a release from before a place was its
   * space's instance (protocol 2.133.0). Kept in the file as they were and never looked up: what they held
   * is the space's entry now (`foldPlaces`). Not written as a field of its own — they go back into `places`.
   */
  filed?: Record<string, PlaceEntry>
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const NO_PROJECT =
  'Nothing has said which project this is, so there is nowhere to keep anything. Open a project in the host, '
  + 'or send projectPath.'

const empty = (): Places => ({ version: 1, places: {}, sessions: {} })

/**
 * Everything recorded for one project. Empty when nothing has been yet.
 *
 * Read once per event and parsed once per version of the file (`reads`, the agent kit's `record/reads`): a listing
 * asks it for every conversation the project has, and in a project with hundreds of spaces reading the whole file
 * each time held this process's one thread for most of a second. What is answered is shared and frozen: nothing may
 * change it (`change` edits a copy of its own).
 */
export function readPlaces(projectPath: string | null | undefined): Result<Places> {
  return reads.event(typeof projectPath === 'string' ? projectPath : '', () => {
    const file = fileFor(projectPath, false)
    return file.ok ? load(file.value) : file
  })
}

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
    const key = placeKey(place)
    const was = Object.hasOwn(places.places, key) ? places.places[key] : undefined
    places.places[key] = {
      epic: place.epic,
      parts: sortedParts(place.parts),
      kehikko: beside(place.kehikko, place.kehikkoName ?? was?.kehikko?.name ?? '', place.kehikkoId ?? was?.kehikko?.id),
      sessions: was?.sessions.includes(id) ? was.sessions : [...(was?.sessions ?? []), id],
      /* What was opened here last is what opens here next. */
      current: id,
      /* Viewing a conversation here does not make it the place's own: that is a person's say (`assign`). */
      ...(was?.own ? { own: was.own } : {}),
    }
    describe(places, id, about, now)
  })
}

/** The kehikko as it is written beside a key: tagged the way the place is, with the id as a note when keyed. */
function beside(kehikko: Place['kehikko'], name: string, seen?: number): PlaceEntry['kehikko'] {
  if (kehikko === null) return null
  if ('id' in kehikko) return { id: kehikko.id, name }
  return typeof seen === 'number' && Number.isSafeInteger(seen) ? { key: kehikko.key, id: seen, name } : { key: kehikko.key, name }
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
    if (was?.home && !now.home) now.home = was.home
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
    if (was?.decision) {
      now.decision ??= was.decision
      delete was.decision
    }
    /* One token, one conversation: the step behind it gives it up. */
    if (was?.token && now.token === was.token) delete was.token
  })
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
  if (had?.home || had?.detached) return read
  return change(projectPath, (places) => {
    const was = places.sessions[from]!
    describe(places, to, { label: was.label })
    places.sessions[to]!.detached = was.detached
    if (was.token && !places.sessions[to]!.token) {
      places.sessions[to]!.token = was.token
      delete was.token
    }
  })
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
    places.sessions[to]!.token = places.sessions[from]!.token
    delete places.sessions[from]!.token
  })
}

/* ------------------------------------------------------------------------ *
 * Where a conversation belongs, and a place's own
 * ------------------------------------------------------------------------ */

/**
 * The place a conversation belongs to, as the record says — or null. A file
 * written before `home` existed says it too, when it can be read as a fact:
 * the one place that lists the conversation, or, of several, the one place
 * that has it as its last open. Anything else is not assigned: never guessed.
 * One a person disconnected (`detached`) and nobody assigned since belongs
 * nowhere: no listing is read for it.
 */
export function homeOf(places: Places, id: string): string | null {
  const entry = Object.hasOwn(places.sessions, id) ? places.sessions[id] : undefined
  const said = entry?.home
  if (said && Object.hasOwn(places.places, said)) return said
  /* A person took it off its place: it belongs nowhere, whatever an older listing still says. */
  if (entry?.detached) return null
  /* The places that list it, from the record's index (`listedAt`): never a scan of every place for every conversation. */
  const listing = listedAt(places, id)
  if (listing.length === 1) return listing[0]!
  const current = listing.filter((key) => places.places[key]!.current === id)
  return current.length === 1 ? current[0]! : null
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

/** A place's own conversation: the one it says, or — in a file from before `own` — its last open. */
export function ownOf(places: Places, key: string): string | null {
  const entry = Object.hasOwn(places.places, key) ? places.places[key] : undefined
  return entry?.own ?? entry?.current ?? null
}

/** The conversation a token was given to, and where it belongs. Null for a token the record does not hold. */
export function byToken(places: Places, token: string): { id: string; home: string | null } | null {
  if (!PLACE_TOKEN.test(token)) return null
  for (const [id, entry] of Object.entries(places.sessions)) if (entry.token === token) return { id, home: homeOf(places, id) }
  return null
}

/**
 * The conversations the record has seen and that belong nowhere: started
 * outside, reported, not yet assigned — and not said to be no Kehikot
 * conversation at all (`ignore`).
 */
export function unassigned(places: Places): string[] {
  return Object.entries(places.sessions)
    .filter(([id, entry]) => entry.seen && !entry.ignored && !homeOf(places, id))
    .map(([id]) => id)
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
  about: { label?: string; lastActive?: number; step?: { module: string; epic: string; id: string }; prepare?: boolean; task?: boolean; title?: string; folder?: string | null } = {},
  now = Date.now(),
): Result<Places> {
  return change(projectPath, (places) => {
    describe(places, id, about, now)
    const entry = places.sessions[id]!
    if (token && PLACE_TOKEN.test(token)) entry.token = token
    if (about.step) entry.step = { module: about.step.module, epic: about.step.epic, id: about.step.id }
    if (about.prepare) entry.prepare = true
    if (about.task) entry.task = true
    if (about.title) entry.title = about.title
    const folder = folderOf({ folder: about.folder }).folder
    if (folder) entry.folder = folder
    /* A disconnected one opened again at a place is not started there: it stays disconnected. */
    if (isDetached(places, id)) return
    listAt(places, place, id)
    const key = placeKey(place)
    if (!entry.home) entry.home = key
    if (!places.places[key]!.own) places.places[key]!.own = id
  })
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
  options: { own?: boolean; label?: string; lastActive?: number; leaving?: string | null } = {},
  now = Date.now(),
): Result<Places> {
  return change(projectPath, (places) => {
    listAt(places, place, id)
    const key = placeKey(place)
    describe(places, id, { label: options.label, lastActive: options.lastActive }, now)
    places.sessions[id]!.home = key
    /* Re-filed from another place (`bring` with a `from`, Jalez/kehikko#817): that place lets it go. */
    if (options.leaving && options.leaving !== key) letGoOf(places, id, options.leaving)
    /* Assigning one that was said to be no Kehikot conversation is the person changing their mind. */
    delete places.sessions[id]!.ignored
    delete places.sessions[id]!.detached
    if (options.own || !places.places[key]!.own) places.places[key]!.own = id
  })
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

/** The place's entry with `id` in its list, made when there is none: what `attach` does, without the `current`. */
function listAt(places: Places, place: NamedPlace, id: string): void {
  const key = placeKey(place)
  const was = Object.hasOwn(places.places, key) ? places.places[key] : undefined
  places.places[key] = {
    epic: place.epic,
    parts: sortedParts(place.parts),
    kehikko: beside(place.kehikko, place.kehikkoName ?? was?.kehikko?.name ?? '', place.kehikkoId ?? was?.kehikko?.id),
    sessions: was?.sessions.includes(id) ? was.sessions : [...(was?.sessions ?? []), id],
    current: id,
    ...(was?.own ? { own: was.own } : {}),
  }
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
  return disconnect(projectPath, id)
}

/** What `detach` does, for a conversation whatever place it is on: off every list, no home, `detached`. */
export function disconnect(projectPath: string | null | undefined, id: string, now = Date.now()): Result<Places> {
  return change(projectPath, (places) => {
    for (const entry of Object.values(places.places)) {
      entry.sessions = entry.sessions.filter((one) => one !== id)
      if (entry.current === id) delete entry.current
      if (entry.own === id) delete entry.own
    }
    describe(places, id, {}, now)
    const session = places.sessions[id]!
    delete session.home
    session.detached = new Date(now).toISOString()
  })
}

/** Whether a person disconnected this conversation and nobody has assigned it since. */
export function isDetached(places: Places, id: string): boolean {
  return Boolean(Object.hasOwn(places.sessions, id) && places.sessions[id]!.detached && !places.sessions[id]!.home)
}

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
    ...(was?.resumed ? { resumed: was.resumed } : {}),
    ...(was?.cutOff ? { cutOff: was.cutOff } : {}),
    ...(was?.decision ? { decision: was.decision } : {}),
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

const SETTINGS = 'settings'

/** How this module's files in the project are read and written: to a temporary file and renamed, so a crash never leaves half a file. */
const FILES: TextFiles = {
  read: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null),
  write: (file, text) => {
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, text)
    renameSync(temporary, file)
  },
}

/** A project's settings for this module, the defaults where the file says nothing (`settingsOf`). */
export function readSettings(projectPath: string | null | undefined): Settings {
  const file = fileFor(projectPath, false, SETTINGS)
  if (!file.ok || !existsSync(file.value)) return { ...DEFAULTS, folders: [] }
  try {
    return settingsOf(JSON.parse(readFileSync(file.value, 'utf8')))
  } catch {
    return { ...DEFAULTS, folders: [] }
  }
}

/** Why each folder on the project's list that is refused is refused (folders.ts): what a session started now is told it was not given. */
export function readRefusedFolders(projectPath: string | null | undefined): string[] {
  const file = fileFor(projectPath, false, SETTINGS)
  if (!file.ok || !existsSync(file.value)) return []
  try {
    const said = JSON.parse(readFileSync(file.value, 'utf8')) as { folders?: unknown } | null
    return refusedFolders(said?.folders)
  } catch {
    return []
  }
}

/**
 * Write a project's settings, whole: a key not given is kept as the file says it. A person's press — in the page, or
 * the host's Settings with its pass — is the only caller.
 */
export function writeSettings(projectPath: string | null | undefined, settings: Partial<Settings>): Result<Settings> {
  const file = fileFor(projectPath, true, SETTINGS)
  if (!file.ok) return file
  const whole = settingsOf({ ...readSettings(projectPath), ...settings })
  /* A press that changes nothing writes nothing. */
  writeWhenChanged(FILES, file.value, `${JSON.stringify(whole, null, 2)}\n`)
  return { ok: true, value: whole }
}

/** How the record is read and written: as every file here (`FILES`), with the `.gitignore` put beside it first. */
const RECORD_FILES: TextFiles = {
  read: (file) => FILES.read(file),
  write: (file, text) => {
    unshared(file)
    FILES.write(file, text)
  },
}

/**
 * What the record is changed to, written once the event being handled is over, and only when its bytes
 * differ from what the file holds (`kehikot-agent-kit/record/quiet`): a turn that marks a conversation
 * working and says since when it is working is one write, and a change to what the file already says is
 * none. A work machine's antivirus scans every file that changes. Everything read here sees what was
 * changed, held or not; what is held is written before the process exits.
 */
const held = new HeldWrites(RECORD_FILES, (file, error) => console.error(`%s: %s could not be written: %s`, ID, file, error instanceof Error ? error.message : String(error)))
process.on('exit', () => held.flush())

/** What is held written now, rather than once the event is over: for a test that reads the file itself. */
export function flushRecord(): void {
  held.flush()
}

/** The record read once per event and parsed once per version, shared frozen (the agent kit's `record/reads`). */
const reads = new RecordReads<Places>((text) => tidy(JSON.parse(text)))

/** How many times a record's text has been parsed in this process: what a test holds to the number of versions read. */
export const recordParses = {
  get count(): number {
    return reads.parses
  },
}

/**
 * Read, change, write — with no `await` anywhere between, on purpose (see the
 * essay above). What is written is held until the event is over (`held`).
 */
function change(projectPath: string | null | undefined, edit: (places: Places) => void | boolean): Result<Places> {
  const file = fileFor(projectPath, true)
  if (!file.ok) return file
  const read = load(file.value, true)
  if (!read.ok) return read
  /* An edit that answers false found nothing to do, and nothing is written. */
  if (edit(read.value) === false) return read
  held.write(file.value, `${JSON.stringify(writtenPlaces(read.value), null, 2)}\n`)
  /* What this event read before the change is not what the record holds now. */
  reads.changed()
  return read
}

/**
 * What the `.gitignore` beside the record says, when this module writes it.
 * See "What travels with the project" at the top.
 */
export const IGNORE = `# Which OpenCode session belongs to which place in this project.
#
# Not shared by default. The sessions themselves are on the computer where
# they ran (OpenCode's own database), so the list means little
# anywhere else, and it holds the first line of what was asked in each.
#
# To share it anyway, delete the two lines below and keep this file: it is
# only written when there is none.
${FILE}.json
${FILE}.json.*.tmp
`

/** Put the `.gitignore` beside the record if the folder has none. A courtesy: failing to is not a reason to lose a write. */
function unshared(file: string): void {
  const ignore = join(dirname(file), '.gitignore')
  try {
    /* `wx`: only ever a new file. One that is there — a link included — is somebody's, and is left. */
    writeFileSync(ignore, IGNORE, { flag: 'wx' })
  } catch {
    /* There already, or the folder cannot be written to — in which case the write below says so. */
  }
}

/** The record in `file`: shared and frozen, parsed once per version of its text (`reads`); `mine`, a copy of the caller's own to change (`change`). */
function load(file: string, mine = false): Result<Places> {
  try {
    const text = held.read(file)
    if (text === null) return { ok: true, value: empty() }
    return { ok: true, value: reads.parsed(file, text, mine) }
  } catch {
    return { ok: false, error: `${file} is not readable JSON. Nothing was changed; fix or remove the file.` }
  }
}

/**
 * What was read, in the shape this file promises. Anything that is not that
 * shape is left out rather than trusted: the file is in somebody's project
 * and may have been edited by hand, or by a release that wrote more.
 */
function tidy(raw: unknown): Places {
  const out = empty()
  if (typeof raw !== 'object' || raw === null) return out
  const { places, sessions } = raw as { places?: unknown; sessions?: unknown }
  if (typeof places === 'object' && places !== null) {
    for (const [key, value] of Object.entries(places)) {
      const place = readPlaceKey(key)
      if (!place || typeof value !== 'object' || value === null) continue
      const entry = value as { kehikko?: { key?: unknown; id?: unknown; name?: unknown } | null; sessions?: unknown; current?: unknown; own?: unknown }
      const seen = entry.kehikko?.id
      const listed: string[] = Array.isArray(entry.sessions) ? [...new Set(entry.sessions.filter((one): one is string => typeof one === 'string' && one.length > 0 && one.length <= 128))] : []
      out.places[key] = {
        epic: place.epic,
        parts: place.parts,
        /* Which kehikko is read off the KEY. Of what is beside it only the name is taken, and the id as a note. */
        /* A space's key names no kehikko (protocol 2.133.0): the kehikko it was last on is what is beside it. */
        kehikko: beside(place.kehikko ?? besideOf(entry.kehikko), typeof entry.kehikko?.name === 'string' ? entry.kehikko.name : '', typeof seen === 'number' ? seen : undefined),
        sessions: listed,
        ...(typeof entry.current === 'string' && listed.includes(entry.current) ? { current: entry.current } : {}),
        ...(typeof entry.own === 'string' && listed.includes(entry.own) ? { own: entry.own } : {}),
      }
    }
  }
  if (typeof sessions === 'object' && sessions !== null) {
    for (const [id, value] of Object.entries(sessions)) {
      if (!id || id.length > 128 || typeof value !== 'object' || value === null) continue
      const entry = value as {
        added?: unknown
        label?: unknown
        lastActive?: unknown
        home?: unknown
        token?: unknown
        seen?: { via?: unknown; at?: unknown }
        ignored?: { at?: unknown }
        detached?: unknown
        background?: unknown
        working?: unknown
        looked?: unknown
        turned?: unknown
        resumeLine?: unknown
        stated?: { state?: unknown; since?: unknown }
        resumed?: { at?: unknown; told?: unknown }
        cutOff?: { through?: unknown; open?: unknown }
        decision?: { at?: unknown; text?: unknown; choices?: unknown }
        step?: unknown
        prepare?: unknown
        task?: unknown
        title?: unknown
        folder?: unknown
      }
      const via = entry.seen?.via
      const cut = cutOffOf(entry.cutOff)
      const decision = decisionOf(entry.decision)
      out.sessions[id] = {
        added: typeof entry.added === 'string' ? entry.added : '',
        label: typeof entry.label === 'string' ? entry.label.slice(0, 200) : '',
        lastActive: typeof entry.lastActive === 'string' ? entry.lastActive : null,
        ...(typeof entry.home === 'string' && readPlaceKey(entry.home) ? { home: entry.home } : {}),
        ...(typeof entry.token === 'string' && PLACE_TOKEN.test(entry.token) ? { token: entry.token } : {}),
        ...((via === 'hook' || via === 'agents') && typeof entry.seen?.at === 'string' ? { seen: { via, at: entry.seen.at } } : {}),
        ...(typeof entry.ignored?.at === 'string' ? { ignored: { at: entry.ignored.at } } : {}),
        ...(typeof entry.detached === 'string' ? { detached: entry.detached } : {}),
        ...(entry.background === true ? { background: true as const } : {}),
        ...(typeof entry.working === 'string' ? { working: entry.working } : {}),
        ...(typeof entry.looked === 'string' ? { looked: entry.looked } : {}),
        ...restartOf(entry),
        ...((entry.stated?.state === 'working' || entry.stated?.state === 'needs-you' || entry.stated?.state === 'finished') &&
        typeof entry.stated.since === 'number' && Number.isSafeInteger(entry.stated.since) && entry.stated.since >= 0
          ? { stated: { state: entry.stated.state, since: entry.stated.since } }
          : {}),
        ...(typeof entry.resumed?.at === 'string' ? { resumed: { at: entry.resumed.at, ...(entry.resumed.told === true ? { told: true } : {}) } } : {}),
        ...(cut ? { cutOff: cut } : {}),
        ...(decision ? { decision } : {}),
        ...(stepOf(entry.step) ? { step: stepOf(entry.step)! } : {}),
        ...(entry.prepare === true ? { prepare: true as const } : {}),
        ...(entry.task === true ? { task: true as const } : {}),
        ...(typeof entry.title === 'string' && entry.title ? { title: entry.title.slice(0, 200) } : {}),
        ...folderOf(entry),
      }
    }
  }
  /* A place is its space's instance (protocol 2.133.0): older entries are found under their space, nothing rewritten (the agent kit's `foldPlaces`). */
  return { version: 1, ...foldPlaces(out, { spaceKeyOf }, (lead, sessions) => ({ ...lead, sessions })) }
}

/** The kehikko written beside a space's key, as a place holds one: by key, else by row number; none when neither reads. */
function besideOf(said: { key?: unknown; id?: unknown } | null | undefined): Place['kehikko'] {
  if (!said) return null
  if (isKehikkoKey(said.key)) return { key: said.key }
  return typeof said.id === 'number' && Number.isSafeInteger(said.id) ? { id: said.id } : null
}

/** A kept step as read back (`taskStepSchema`'s shape), or null for anything that is not one. */
function stepOf(raw: unknown): { module: string; epic: string; id: string } | null {
  const read = taskStepSchema.safeParse(raw)
  return read.success ? { module: read.data.module, epic: read.data.epic, id: read.data.id } : null
}

/** A kept question as read back, or null for anything that is not one. */
function decisionOf(raw: { at?: unknown; text?: unknown; choices?: unknown } | undefined): KeptDecision | null {
  if (!raw || typeof raw.at !== 'number' || !Number.isSafeInteger(raw.at) || raw.at < 0 || typeof raw.text !== 'string' || !raw.text.trim()) return null
  const choices = messageChoicesSchema.safeParse(raw.choices)
  return { at: raw.at, text: raw.text.slice(0, 1000), choices: choices.success ? choices.data : [] }
}

/** A cut-off mark as read back, or null for anything that is not one. At most eight tasks are kept open. */
function cutOffOf(raw: { through?: unknown; open?: unknown } | undefined): { through: number; open: CutOff[] } | null {
  if (!raw || typeof raw.through !== 'number' || !Number.isFinite(raw.through)) return null
  const open = Array.isArray(raw.open)
    ? raw.open.flatMap((one: unknown): CutOff[] => {
        const said = one as Partial<CutOff> | null
        if (!said || typeof said.at !== 'number' || typeof said.summary !== 'string' || (said.kind !== 'turn' && said.kind !== 'ended' && said.kind !== 'stopped' && said.kind !== 'failed')) return []
        return [{ at: said.at, kind: said.kind, summary: said.summary.slice(0, 200), tasks: typeof said.tasks === 'number' && said.tasks > 0 ? Math.min(99, Math.trunc(said.tasks)) : 1 }]
      })
    : []
  return { through: raw.through, open: open.slice(-8) }
}

/** The record's path, checked to resolve inside the project. `make` creates the folder first. */
function fileFor(projectPath: string | null | undefined, make: boolean, name: string = FILE): Result<string> {
  const root = projectRoot(projectPath)
  if (!root.ok) return root

  const dir = moduleDir(root.value, ID)!
  const levels = [kehikotDir(root.value)!, dir]
  /* Checked before making anything, so a folder that escapes is never written
     into, and again after, for what mkdir just made. */
  const escaped = escapesAny(root.value, levels)
  if (escaped) return { ok: false, error: escaped }
  if (make) {
    mkdirSync(dir, { recursive: true })
    const after = escapesAny(root.value, levels)
    if (after) return { ok: false, error: after }
  }
  const file = moduleFile(root.value, ID, name)!
  if (existsSync(file)) {
    const out = escapes(root.value, file)
    if (out) return { ok: false, error: out }
  }
  return { ok: true, value: file }
}

/** The project's folder, resolved, or the sentence saying why it is not one. */
export function projectRoot(projectPath: string | null | undefined): Result<string> {
  const raw = typeof projectPath === 'string' ? projectPath.trim() : ''
  if (!raw) return { ok: false, error: NO_PROJECT }
  if (!isAbsolute(raw)) return { ok: false, error: `"${raw}" is not an absolute path.` }
  try {
    const real = realpathSync(raw)
    if (!statSync(real).isDirectory()) return { ok: false, error: `"${raw}" is not a folder.` }
    return { ok: true, value: real }
  } catch {
    return { ok: false, error: `there is no folder at "${raw}" on this machine.` }
  }
}

function escapesAny(root: string, paths: string[]): string | null {
  for (const path of paths) {
    if (!existsSync(path)) continue
    const escaped = escapes(root, path)
    if (escaped) return escaped
  }
  return null
}

function escapes(root: string, child: string): string | null {
  let real: string
  try {
    real = realpathSync(child)
  } catch {
    return `${child} could not be resolved, so nothing is read or written through it.`
  }
  return within(root, real) ? null : `${child} resolves to ${real}, outside the project. Refused rather than followed.`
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
