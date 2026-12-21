import { KEHIKOT_DIR, messageChoicesSchema, taskStepSchema } from 'kehikot-module-protocol'
import { type CutOff } from './cutoff.ts'
import { folderOf } from 'kehikot-agent-kit/serve/folder'
import { foldPlaces } from 'kehikot-agent-kit/record/places'
import { restartOf } from 'kehikot-agent-kit/record/restart'
import { beside } from 'kehikot-agent-kit/record/belong'
import { isKehikkoKey, readPlaceKey, spaceKeyOf, type Place } from './place.ts'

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
  /** A person made this run a place's own: it is theirs, and stays (the agent kit's `record/runs`). */
  kept?: true
  /** When this run left its place's list, having ended done and idle (the agent kit's `sweepRuns`). Gone when it works again. */
  cleared?: string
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

export const NO_PROJECT =
  'Nothing has said which project this is, so there is nowhere to keep anything. Open a project in the host, '
  + 'or send projectPath.'

export const empty = (): Places => ({ version: 1, places: {}, sessions: {} })

/**
 * What was read, in the shape this file promises. Anything that is not that
 * shape is left out rather than trusted: the file is in somebody's project
 * and may have been edited by hand, or by a release that wrote more.
 */
export function tidy(raw: unknown): Places {
  const out = empty()
  if (typeof raw !== 'object' || raw === null) return out
  const { places, sessions } = raw as { places?: unknown; sessions?: unknown }
  readPlaceEntries(places, out)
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
        kept?: unknown
        cleared?: unknown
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
        ...(entry.kept === true ? { kept: true as const } : {}),
        ...(typeof entry.cleared === 'string' ? { cleared: entry.cleared } : {}),
        ...(typeof entry.title === 'string' && entry.title ? { title: entry.title.slice(0, 200) } : {}),
        ...folderOf(entry),
      }
    }
  }
  /* A place is its space's instance (protocol 2.133.0): older entries are found under their space, nothing rewritten (the agent kit's `foldPlaces`). */
  return { version: 1, ...foldPlaces(out, { spaceKeyOf }, (lead, sessions) => ({ ...lead, sessions })) }
}

function readPlaceEntries(places: unknown, out: Places) {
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
}

/** The kehikko written beside a space's key, as a place holds one: by key, else by row number; none when neither reads. */
export function besideOf(said: { key?: unknown; id?: unknown } | null | undefined): Place['kehikko'] {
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
