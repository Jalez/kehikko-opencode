import { attachedIds } from 'kehikot-agent-kit/record/belong'
import { inRecordedFolders } from './runFolder.ts'
import { elsewhereOf, sameProject, theRuns, type Elsewhere, type Run, type Runs } from './live.ts'
import { readPlaceKey, spaceKeyOf } from './place.ts'
import { PROGRAM, headOf, home, type Program, type Recorded, type Running, type State } from './program.ts'
import { follow, homeOf, isCleared, isDetached, listedAt, ownOf, projectRoot, readPlaces, recordedIds, sessionsAt, type Places } from './record.ts'
import { placeSpace } from './spaces.ts'
import { contextWords, costSaid, percentOf, type Context } from './meter.ts'

/** The program, asked about each conversation in the folder it ran in (the kit's `inFolders`). */
export const FOLDERED = inRecordedFolders(PROGRAM)

/** One session, as a row in a list. */
export interface Row {
  id: string
  /** What it is called: its name, else OpenCode's title for it, else its first prompt. `''` when it has none yet. */
  label: string
  /** The first line of its first prompt, when that is not already the label. */
  firstPrompt?: string
  /** The last thing its person said. */
  lastPrompt?: string
  /** The pull requests it opened or pushed to, newest last. */
  prs?: { number: number; url: string }[]
  /** Milliseconds, or null when nothing is known. */
  lastActive: number | null
  /** Whether this module is running it now. */
  running: boolean
  /**
   * What its program last said it is doing, and since when — for one that is
   * running and has said. Absent otherwise: a copy too old to say, a session
   * nobody has spoken to yet, one that is not running.
   */
  state?: State
  since?: number
  /**
   * Set when the record lists it for this place and OpenCode has nothing
   * by that id on this computer: it ran on another one, or its transcript has
   * been cleaned away here. It cannot be opened, and is shown so that the
   * list agrees with the file.
   */
  missing?: true
  /**
   * Set when OpenCode is running it in a process this module did not
   * start, as the program itself said a moment ago (its processes by `--session` in `ps`, `active` in program.ts):
   * `background` is a session with no terminal, and opening it here attaches
   * to it — no second process; anything else is open in a terminal or an
   * editor, cannot be attached to, and opening it here asks first. Absent
   * when nothing else has it, and when the program cannot be asked.
   */
  elsewhere?: Elsewhere
  /**
   * For one this module is running: `background` when what runs here is a
   * view of a background session, `copy` when a person opened it here beside
   * another process that has it too. Absent for a session that is only here.
   */
  as?: 'background' | 'copy'
  /**
   * How full its context window is, its model, cost and compactions, as its plugin and — for
   * the cost — its record say (meter.ts). Only on the place's own rows; absent
   * when nothing is known.
   */
  context?: Context
  /**
   * Among the project's others: the places of the SAME TOP-LEVEL SPACE that already
   * hold this session — under other sub-spaces, or on another kehikko — in words.
   * Those are the ones most likely to be wanted, and they are listed first.
   */
  near?: string[]
  /**
   * Among the project's others: it belongs to no place (never assigned, or taken off one with
   * "Disconnect this conversation") and was not said to be no Kehikot conversation. The chooser never
   * lists these: typing the command in one connects it.
   */
  unplaced?: true
}

export interface Listing {
  ok: true
  program: {
    name: string
    /** The binary, or null when it was not found. `foundAt` is the same with the home folder as `~`. */
    found: string | null
    foundAt: string | null
    looked: string[]
    /** The same, short enough for one sentence: PATH as one word, then the usual places. */
    where: string
    /** What an installed copy lacks, when it is too old to use. Null otherwise. */
    lacks: string | null
    install: { line: string; lands: string }
    /**
     * Whether the program could be asked what is running elsewhere: `yes`, or
     * why not. `too-old` is a copy that cannot be asked;
     * its rows never say `elsewhere`, which is then not the same as nothing
     * running elsewhere.
     */
    asked: 'yes' | 'too-old' | 'failed'
  }
  /** The sessions of this place, in the order they were added. */
  sessions: Row[]
  /** The one last open here, which opens directly. Null, or absent, when the place has none. */
  current?: string | null
  /** This place's OWN conversation: the one its frame names as its own. Null when it has none. */
  attached?: string[]
  own?: string | null
  /** Where each listed conversation belongs, by id, when it belongs to another place: that place in a few words. */
  homes?: Record<string, string>
  /** Whether sessions started outside Kehikot are reported here (the SessionStart hook is installed). */
  hook?: boolean
  /**
   * The project's other sessions: they belong to no place, or to another.
   * The ones another place of this space holds first (`near`), then the rest,
   * each by when it was last active.
   */
  others: Row[]
  /**
   * Everything running, in any project. Said, and not counted against
   * anything: there is no number of sessions at which an open is refused.
   */
  running: { id: string; label: string; projectPath: string; place: string | null; here: boolean; startedAt: number; state?: State; since?: number }[]
}

/**
 * A session's context as the MCP tool says it: the figures, and one line in words. What cannot be
 * known is said as such: `windowFromOpenCode` is false until OpenCode has said its window, and the split
 * of the window by kind (instructions, tools, messages) is written nowhere.
 */
export function contextSaid(context: Context) {
  return {
    said: `${contextWords(context).line}${context.soon ? ' — compacts soon' : ''}`,
    tokens: context.tokens,
    window: context.window,
    windowFromOpenCode: context.windowSure,
    percent: context.percent,
    compactsAtAbout: context.compactAt,
    compactsAtPercent: percentOf(context.compactAt, context.window),
    compactsSoon: context.soon,
    ...(context.afterCompact ? { afterCompact: true } : {}),
    model: context.model,
    ...(context.cost ? { cost: { usd: Number(context.cost.usd.toFixed(4)), said: costSaid(context.cost.usd), live: context.cost.live } } : {}),
    ...(context.compacted ? { compacted: { times: context.compacted.times, last: { ...context.compacted.last, at: context.compacted.last.at === null ? null : new Date(context.compacted.last.at).toISOString() } } } : {}),
    ...(context.split ? { lastRequest: context.split } : {}),
    at: context.at === null ? null : new Date(context.at).toISOString(),
  }
}

/**
 * The run that is running conversation `id` now: the one whose process is on it. A run is on the
 * conversation it last settled on — after `/clear` or `/resume` in it, the new one — so the
 * conversation it was opened under, and has left, is not running in it any more.
 */
export function runOf(live: readonly Run[], id: string): Run | undefined {
  return live.find((one) => (one.settled ?? one.id) === id)
}

/** A state in words an agent reads without the key to `needs-you`. */
export const DOING = { working: 'working on a turn', 'needs-you': 'waiting for its person', finished: 'its turn is over; at its prompt' } as const

/** A running session's state, as the fields a row carries: nothing when nothing is known. */
const stated = (run: Run | undefined): { state?: State; since?: number } => (run?.state ? { state: run.state, since: run.stateSince } : {})

/**
 * Where a session is running besides here, as a row says it.
 *
 * For one this module runs, what the run itself knows: the background
 * session it is a view of, or the process it was opened as a copy beside.
 * For one it does not, what the program said just now.
 */
export function besides(id: string, run: Run | undefined, running: Running, runs: Runs): { elsewhere?: Elsewhere; as?: 'background' | 'copy' } {
  if (run) {
    if (run.joined) return { elsewhere: elsewhereOf(run.joined), as: 'background' }
    if (run.copyOf) return { elsewhere: elsewhereOf(run.copyOf), as: 'copy' }
    return {}
  }
  const { background, open } = runs.others(running, id)
  const there = background ?? open
  return there ? { elsewhere: elsewhereOf(there) } : {}
}

/** A recorded place in a few words: its space ("space Auth › Login"), and what its kehikko is called. */
function placeSaid(entry: Places['places'][string]): string {
  return [placeSpace(entry), entry.kehikko?.name || ''].filter(Boolean).join(' · ')
}

/**
 * The project's sessions that are not this place's, most likely wanted first:
 * the ones another place of the SAME TOP-LEVEL SPACE holds — other sub-spaces, another
 * kehikko — and then the rest, each group by when it was last active (which
 * is the order `held` arrives in).
 *
 * A place with no space has no "same space": nothing is near it.
 */
export function ordered(held: readonly Recorded[], here: readonly string[], key: string, places: Places): { one: Recorded; near: string[] }[] {
  const epic = readPlaceKey(key)?.epic ?? null
  const shown = new Set(here)
  /* The places that list each conversation come from the record's index (`listedAt`), never a scan of every place for every conversation. */
  const all = held
    .filter((one) => !shown.has(one.id))
    .map((one) => ({
      one,
      near: epic === null ? [] : listedAt(places, one.id).flatMap((other) => (other !== key && places.places[other]!.epic === epic ? [placeSaid(places.places[other]!)] : [])),
    }))
  return [...all.filter((each) => each.near.length), ...all.filter((each) => !each.near.length)]
}

/**
 * What the page draws a place from.
 *
 * A place's sessions are the ones the record lists for it, plus any that is
 * running for it and does not exist yet — a new session nobody has spoken to
 * is in memory only (see `record.ts`), and a page that reloads has to find it
 * rather than start a second one beside it.
 */
async function listingData(projectPath: string, key: string, runs: Runs, program: Program, projectId: string | null) {
  const root = projectRoot(projectPath)
  if (!root.ok) return root
  /* A key an older page spelled (epic, parts and kehikko) is its space's: asked for under the one spelling. */
  const filed = spaceKeyOf(key)
  if (!filed) return { ok: false as const, error: 'That is not a place.' }
  key = filed
  const recorded = readPlaces(root.value)
  if (!recorded.ok) return recorded
  /* The page framed in this project: the background sessions of all its places are listed from now on, viewed or not. */
  runs.know(root.value)

  const found = program.find()
  const able = found.file ? await program.supports(found.file) : { ok: true, missing: null, tells: false, lists: false }
  const live = runs.sessions().filter(run => !run.switchedTo)
  /* A session started before this project's folder was renamed is still this project's: it is
     followed to the new folder (`claim`), never matched by the path string alone. */
  for (const run of live) runs.claim(run, root.value, projectId)
  const ours = (run: Run) => sameProject(run, root.value, projectId)
  /* A running session that had not been recorded, or named, the last time the
     program spoke may have been since: somebody is about to read the list. */
  await Promise.all(live.filter((run) => !run.settled || !run.label).map((run) => runs.settle(run).catch(() => {})))
  /* With the ids the record names, which may be under the folder's old name (a renamed project). */
  const all = await program.sessions(root.value, recordedIds(recorded.value))
  const known = new Map(all.map((one) => [one.id, one]))
  /* Asked now, for this list, and kept nowhere: what is running elsewhere a
     moment from now is asked again when a session is opened (live.ts). */
  const running: Running = found.file && able.ok ? await runs.running(found.file) : { known: false, why: 'failed' }

  /* A conversation OpenCode carried on under a new id is listed under the new one: the old id
     is a step behind it, and opening it would start another copy of an old point in it. The
     record is brought along, so that the next open — here or anywhere — goes straight there. */
  const holding = new Set<string>([...(running.known ? running.active.map((one) => one.session) : []), ...runs.sessions().flatMap((run) => (run.settled ? [run.settled] : []))])
  let read = recorded
  for (const id of sessionsAt(recorded.value, key)) {
    const head = headOf(id, known, holding)
    if (head === id) continue
    const moved = follow(root.value, id, head, { label: known.get(head)?.label, lastActive: known.get(head)?.lastActive })
    if (!moved.ok) continue
    const again = readPlaces(root.value)
    if (!again.ok) return again
    read = again
  }
  /* What has been carried on elsewhere is not offered beside where it went. */
  const held = all.filter((one) => !(one.next ?? []).some((next) => known.has(next)))

  /* A session running in this folder that nothing here started and no place holds is a fact
     about this project too: listed as not yet assigned, never guessed into a place. */
  if (running.known) {
    for (const one of running.active) {
      if (one.cwd !== root.value || live.some((run) => run.id === one.session || run.settled === one.session)) continue
      if (!homeOf(read.value, one.session)) runs.sighted(root.value, one.session, 'agents', one.name)
    }
    const again = readPlaces(root.value)
    if (again.ok) read = again
  }

  return { ok: true as const, root, key, read, found, able, live, ours, running, held, known, runs, program }
}

type ListingData = Extract<Awaited<ReturnType<typeof listingData>>, { ok: true }>

function listingRow({ live, read, known, runs, running }: ListingData) {
  return (id: string): Row => {
    const run = runOf(live, id)
    const kept = Object.hasOwn(read.value.sessions, id) ? read.value.sessions[id] : undefined
    const keptAt = kept?.lastActive ? Date.parse(kept.lastActive) : NaN
    const said = known.get(id)
    const label = runs.titled(id, said, kept) || run?.label || kept?.label || ''
    return {
      id,
      label,
      ...(said?.firstPrompt && said.firstPrompt !== label ? { firstPrompt: said.firstPrompt } : {}),
      ...(said?.lastPrompt && said.lastPrompt !== label ? { lastPrompt: said.lastPrompt } : {}),
      ...(said?.prs?.length ? { prs: said.prs } : {}),
      lastActive: known.get(id)?.lastActive ?? (Number.isFinite(keptAt) ? keptAt : (run?.startedAt ?? null)),
      running: Boolean(run),
      ...stated(run),
      /* Neither the program's nor running: all there is of it here is the row in the record. */
      ...(known.has(id) || run ? {} : { missing: true as const }),
      /* A run Kehikot started for the space: never what the place opens, and gone from it once done (the agent kit's `record/runs`). */
      ...(kept?.task && !kept.kept ? { task: true as const } : {}),
      ...besides(id, run, running, runs),
    }
  }
}

export async function listing(
  projectPath: string,
  key: string,
  runs: Runs = theRuns(),
  program: Program = FOLDERED,
  /** The project's permanent id (`context.projectId`), when the page has one: what a run is matched by. */
  projectId: string | null = null,
): Promise<Listing | { ok: false; error: string }> {
  const data = await listingData(projectPath, key, runs, program, projectId)
  if (!data.ok) return data
  return renderListing(data)
}

async function renderListing(data: ListingData): Promise<Listing> {
  const { root, key, read, found, able, live, ours, running, held, runs, program } = data
  const row = listingRow(data)
  const here = sessionsAt(read.value, key)
  for (const run of live) {
    const id = run.settled ?? run.id
    /* One a person disconnected is not put back by its run still going. */
    if (ours(run) && run.key === key && !here.includes(id) && !isDetached(read.value, id) && !isCleared(read.value, id)) here.push(id)
  }

  const install = program.install()
  return {
    ok: true,
    program: {
      name: program.name,
      found: found.file,
      foundAt: found.file ? tidy(found.file) : null,
      looked: found.looked,
      where: lookedIn(found.usual),
      lacks: able.ok ? null : able.missing,
      install: { line: install.line, lands: install.lands },
      asked: running.known ? 'yes' : running.why,
    },
    sessions: await Promise.all(
      here.map(async (id) => {
        const one = row(id)
        const context = one.missing ? null : await runs.contextOf(root.value, id).catch(() => null)
        return context ? { ...one, context } : one
      }),
    ),
    current: (() => {
      const entry = Object.hasOwn(read.value.places, key) ? read.value.places[key] : undefined
      return entry?.current && here.includes(entry.current) ? entry.current : null
    })(),
    attached: attachedIds(read.value, key),
    own: (() => {
      const own = ownOf(read.value, key)
      return own && here.includes(own) ? own : null
    })(),
    homes: Object.fromEntries(
      here.flatMap((id) => {
        const home = homeOf(read.value, id)
        return home && home !== key && Object.hasOwn(read.value.places, home) ? [[id, placeSaid(read.value.places[home]!)]] : []
      }),
    ),
    hook: false,
    others: ordered(held, here, key, read.value).map(({ one, near }) => ({
      ...row(one.id),
      ...(near.length ? { near } : {}),
      ...(!homeOf(read.value, one.id) && !(Object.hasOwn(read.value.sessions, one.id) && read.value.sessions[one.id]!.ignored) ? { unplaced: true as const } : {}),
    })),
    running: live.map((run) => ({
      id: run.settled ?? run.id,
      label: run.label,
      projectPath: run.projectPath,
      place: run.key,
      here: ours(run) && run.key === key && !isDetached(read.value, run.settled ?? run.id),
      startedAt: run.startedAt,
      ...stated(run),
    })),
  }
}

/** Where the program was looked for, in few enough words for one sentence. The whole list is `looked`. */
export function lookedIn(usual: readonly string[], at = home()): string {
  return ['PATH', ...usual.slice(0, 3).map((dir) => tidy(dir, at))].join(', ')
}

/** A path with the home folder written as `~`, as a person would say it. */
function tidy(path: string, at = home()): string {
  return at && path.startsWith(`${at}/`) ? `~${path.slice(at.length)}` : path
}
