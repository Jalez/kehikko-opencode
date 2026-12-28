import { TURN_REMINDER } from 'kehikot-module-protocol'
import type { ReportSubmission } from 'kehikot-agent-kit/serve/delivery'
import { rowPlace } from 'kehikot-agent-kit/record/activity'
import { UsageLimits, type UsageLimit } from 'kehikot-agent-kit/run/usage-limits'
import { limitWords, type LimitSaid } from './usage.ts'
import { sameProject, projectIdAt } from 'kehikot-agent-kit/record/live-files'
import { TELL_ENV, type UpgradeServer, noticeAsks, terminalLibraries, terminalServer, RESUME_SETTING } from 'kehikot-agent-kit/serve/session-server'
import { withAddress, TitledRuns } from 'kehikot-agent-kit/run/session-runs'
import { CLOSED, opening as parseOpening, type Opening as Frame, type TaskFields, type Showing, type Follower as LiveFollower, type Metered as LiveMetered, type RunsOptions as LiveOptions, placedActivity, singlePlace, uncheckedLine as unchecked } from 'kehikot-agent-kit/run/opening'
import { sessionActivity } from 'kehikot-agent-kit/record/activity'
import { type ForegroundRun, openedTurn, foregroundLaunch } from 'kehikot-agent-kit/run/lifecycle'

import { change as changeAttachment } from './recordStorage.ts'
import { attachedIds } from 'kehikot-agent-kit/record/belong'

import { type AgentMessage, PREPARE_SAYS, restartOf, resumeLine, type DeliveryState, DECISION_EVENT, RESEARCH_COMPLETE_EVENT, STALLED_EVENT, TURN_KINDS, turnEnd, turnReminder, type TurnKind, type TaskStep } from 'kehikot-module-protocol'
import { inboxDecisions, decisionRows, decisionPriority } from './decisions.ts'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'

import { saidName } from './names.ts'

import type { PostingAsked } from 'kehikot-agent-kit/serve/posting'
import { inFolders } from 'kehikot-agent-kit/serve/folder'
import { type Notice, type Command } from 'kehikot-agent-kit/run/live'

import { hadTurn } from 'kehikot-agent-kit/record/restart'
import { type Waiting } from 'kehikot-agent-kit/serve/needs-you'
import { checkFolder } from './runFolder.ts'

import { mintTicket, pasted, sameTicket } from 'kehikot-module-protocol/serve'

import { Gauges, contextOf, type Context, type Reported } from './meter.ts'
import { placeKey, readPlaceKey } from './place.ts'
import { placeSpace } from './spaces.ts'
import { type CutOff, cutOffs, cutOffWords, lastPrompt, midTurn } from './cutoff.ts'
import { LABEL_CHARS, PROGRAM, WORDS, headOf, home, learnSession, learnedSession, recordFile, type Able, type Active, type ActiveStatus, type Program, type State } from './program.ts'
import { PLACE_TOKEN, recordedFolder, assign, attach, born, readsOnly, startedForSpace, byToken, follow, homeOf, isDetached, isPlaceless, placeAt, markSession, markSessions, note, projectRoot, readPlaces, readRefusedFolders, readSettings, recordedIds, sighted, tokenFor, type NamedPlace, type Places } from './record.ts'

import { readKeptGuards, writeKeptGuards } from './restarted.ts'
import { removeKit, sessionKit, sweepKits, writeUnguarded } from './skills.ts'
import { askedProviders, keptAt } from './workQueue.ts'
import { sessionFlags, spaceRunRule, type SpaceRunRule } from './settings.ts'
import { extraFolders, refusedLine } from './folders.ts'

/** The project's flags without its chosen agent (protocol 2.126.0: one that only reads runs the plan agent). */
const withoutAgent = (flags: readonly string[]): string[] => flags.filter((one, i) => one !== '--agent' && flags[i - 1] !== '--agent')
import { configDirOf, freshToken, hostDoors, withOwnDoor, hostPlace } from './doorConfig.ts'
import { AGENT_ID, AGENT_TYPE, FOUND_MOST, isResearch, taskLine, type Found, type Told } from './research.ts'
import { CLEAR, type GuardNeeds, context, guard, readTold, unguardedHook, type GuardAnswer, type HookAnswer } from './context.ts'

import { ID } from './manifest.ts'

import { betweenTools } from 'kehikot-agent-kit/serve/between-tools'

export { type Fenced, fenced, sayable } from 'kehikot-agent-kit/run/fence'
import { placeOf } from 'kehikot-agent-kit/run/place'

import { type Viewers } from 'kehikot-agent-kit/run/viewers'

export { placeName, readPlace, placeOf } from 'kehikot-agent-kit/run/place'
import { type Refusal } from 'kehikot-agent-kit/run/project'
export { type RecordedPlace, type Refusal, movedWord, runHome, type Elsewhere, elsewhereOf } from 'kehikot-agent-kit/run/project'
import { endOf } from 'kehikot-agent-kit/run/rows'
export { type ActivityRow, endOf, needsYou } from 'kehikot-agent-kit/run/rows'

export { type Pty, type Spawn, type Screen, type Viewer, type Connection, type Held } from 'kehikot-agent-kit/run/pty'

/** What git says of one folder's work (the protocol's `SessionFacts`). */

/**
 * The sessions that are running, and the socket a page watches one through.
 *
 * ## What is different from Terminal, and it is the point of this file
 *
 * In `kehikko-terminal` a shell lives exactly as long as its socket: the page
 * closes, the socket closes, the pty is killed. That is right for a shell and
 * wrong here. What runs in this pty is an agent that may be twenty minutes
 * into something, and a page reload — which the plumbing does by itself when
 * it finds the page older than its server, and Vite's client does on its own
 * — would end it mid-edit.
 *
 * So a session is owned by THIS PROCESS, not by a socket. A socket is a
 * viewer: it attaches, is sent the screen as it stands, then follows along,
 * and when it goes away nothing else happens. The screen it is sent comes
 * from a second emulator kept here, headless, fed every byte the pty
 * produces — the same arrangement a code editor uses to bring a terminal back
 * after its window reloads. A viewer that returns sees what it would have
 * seen had it never left.
 *
 * A session ends when the program in it exits, when a person ends it from the
 * list, or when this process stops. Never merely because nobody is looking:
 * an agent at work is left to finish.
 *
 * ## There is no limit, and nothing is ever refused for room
 *
 * A place has its session, and going to the place opens it — every time,
 * however many others are running. There used to be a bound here (six), and
 * at it every open was refused and the person was shown a list and asked to
 * end something. Nobody had asked for that, and it locked a person out of
 * their own work: the app does not make a person do its housekeeping. So
 * there is no count anywhere in this file, and no open is refused because of
 * what else is running.
 *
 * What keeps the number of processes down is quiet, and is not a person's
 * business. Two things are ended without anybody choosing, and neither loses
 * anything:
 *
 *  - what was never a session — opened by looking at a place, never typed
 *    into, never recorded — a moment after nobody is looking
 *    (`UNTOUCHED_GRACE`);
 *  - a session nobody is looking at that has been done with its turn for a
 *    long time (`QUIET_REST`). It is a process put away, not a conversation:
 *    a session is resumable by id, and the next visit to its place starts
 *    the program again on the same one, without a question and without a
 *    message.
 *
 * Never one somebody has on screen, never one that is working, and never one
 * that is waiting for an answer.
 *
 * ## Told, not read
 *
 * Whether a session is working, waiting for the person or done with its turn
 * is something the program SAYS (`reports` in program.ts): at each of those
 * moments its plugin (plugin/opencode/kehikot.js) posts one word to this process over
 * loopback. Nothing here reads a screen to guess at it.
 *
 * What stands behind that word:
 *
 *  - **A secret per run**, minted here when the pty is started and handed to
 *    it in the environment — never on a command line, never in a file. A
 *    report is taken only when it names a running session AND carries that
 *    session's own secret. Everything the program starts inherits the
 *    environment, so the agent in the pty and whatever a project's own hooks
 *    run can read it: the most either can do with it is misstate the state of
 *    the one session they are already inside. It cannot speak for another
 *    session, and it opens no other door — it is not the page's ticket.
 *  - **Only an event's name is heard.** A name this program does not use is
 *    dropped. Nothing a report carries is stored, shown or logged, so a
 *    report cannot put a sentence in front of a person.
 *  - **A report cannot ask for anything.** The most a false one does is move
 *    a dot, send one notice about its own session, or keep its own process
 *    from being put away. Notices are rationed (`NOTICES_AT_ONCE`), so it cannot
 *    fill a panel either.
 *
 * Two things the program does not report are covered from this side, and
 * both are in `program.ts` at length: a person typing into a session that
 * was waiting for them has answered it, and a session called working that
 * has printed nothing for minutes is not (`STALE_WORK`).
 *
 * A program too old to report, or one whose reports never arrive, has no
 * state. Everything else is as it was, including the rule that used to be
 * the only one: put away after a long silence.
 *
 * When this process stops, what stops with it is the pty of each run, and the
 * OpenCode process in it: a session's hooks and doors are per-run settings, and
 * OpenCode runs a session with per-run settings in its own process rather than on
 * its shared background server (see `fresh` in program.ts). The next open of
 * the place resumes it by id. What a restart cut off mid-turn is looked for
 * when a project is first named (`recover`).
 *
 * ## A conversation that is already open somewhere else
 *
 * A session this process started is found in `runs`, and a second viewer is
 * put on it. One it did NOT start — open in another terminal, an editor, the
 * OpenCode app — is asked about before every resume (`active` in program.ts:
 * which `opencode` process was started on the conversation). Open elsewhere, nothing
 * is started and the page asks; only a person's "open it here anyway" resumes
 * it, and OpenCode, which keeps no lock on one, then has it open twice. When the program cannot be asked, it is resumed
 * as before, and that is SAID. Nothing here stops, signals or takes over a
 * process this module did not start.
 *
 * ## The fence
 *
 * Unchanged from Terminal, whose `shell.ts` argues it at length: loopback
 * bind, `Origin` and `Host` checked on the upgrade, and the ticket this
 * process printed into its own page carried in the socket's first frame, with
 * nothing started until that frame has been read. It keeps other pages out.
 * It does not keep out a program already running as this user, which could
 * run `opencode` itself without asking.
 *
 * What a socket can ask for is narrower than there: not a shell, but this one
 * program, in a folder that exists, on a session id this module minted or the
 * program already holds for that folder — and, once, the vendor's installer
 * when the program is missing. No argument arrives over the wire.
 */

export const TICKET = mintTicket()

/** What the program is told it is running in. */

/** How much of what scrolled past a returning viewer is given back. */

/**
 * How long a session nobody is looking at is left before its process is put
 * away — once it is done.
 *
 * Each running session is an agent holding a few hundred megabytes, and a
 * session keeps running when a person looks elsewhere, so one would
 * accumulate for every place ever worked in. The ones worth keeping are the
 * ones in the middle of something, and which those are is no longer guessed
 * at: the program says (see "Told, not read", and `rest` for the rule). A
 * session that has FINISHED its turn, and has been left alone for this long
 * since, is put away. One that is working, or waiting for an answer, never
 * is.
 *
 * Half an hour, so that a person who stepped away from a place mid-thought
 * comes back to the same process: to the line they had typed and not sent.
 *
 * ## When the program says nothing: silence, as before
 *
 * A copy too old to report, and a session whose reports do not arrive, are
 * judged the way every session used to be — by how long the program has
 * printed nothing:
 *
 *  - Waiting at its prompt, OpenCode prints NOTHING. Measured on 2.1.296:
 *    started in a pty, brought to its prompt, nothing typed, and every byte
 *    it printed in twenty minutes timed. There were 1133 of them, and the
 *    last came eleven seconds after it started.
 *  - Working, it draws a spinner and a running clock for as long as a turn
 *    or a tool lasts: several writes a second (the numbers are at
 *    `STALE_WORK`, below).
 *
 * There the time is counted from the last byte the program printed, the last
 * thing a person typed, or the moment the last person looked away —
 * whichever is latest. It is the weaker rule and it is known to be: a
 * question left on screen is as silent as a prompt, and under this rule is
 * put away with it. That is what being told is for.
 *
 * What is put away is the process. The conversation is the program's record,
 * and the next visit to the place resumes it by id (`open`, below).
 * `KEHIKOT_OPENCODE_QUIET_MS` moves it; it is not a limit anybody can run into.
 */
export const QUIET_REST = Math.max(1_000, Math.trunc(Number(process.env.KEHIKOT_OPENCODE_QUIET_MS) || 30 * 60_000))
/** The environment a report is made from. Read by the session's plugin (`plugin/opencode/kehikot.js`) and by nothing else. */
export { TELL_ENV }
/** What the plugin sends, once, to a conversation a restart cut off (`RESUME_LINE`): the sentence and the conversation. */
export const SAY_ENV = { line: 'KEHIKOT_OPENCODE_SAY', to: 'KEHIKOT_OPENCODE_SAY_TO' } as const
/** The conversation a resumed session was opened on, for its plugin to say whether it is at its prompt (`Ready`) before any turn. */
export const OPENED_ENV = 'KEHIKOT_OPENCODE_OPENED'

/** Where each of the plugin's words says the session is (`status`). The others say nothing of it. */
const WHERE: Record<string, ActiveStatus> = {
  Ready: 'idle',
  SessionStart: 'busy',
  UserPromptSubmit: 'busy',
  PostToolUse: 'busy',
  PermissionRequest: 'waiting',
  AskUser: 'waiting',
  Stop: 'idle',
  Interrupt: 'idle',
}

/** What Compact and Clear type at the prompt: OpenCode's own slash commands, exactly as a person types them (`/compact`, and `/clear`, an alias of `/new`, in its TUI at v1.19.5). */
export { COMMANDS, type Command, TYPING_QUIET_MS } from 'kehikot-agent-kit/run/live'
/** How long after a command's text its Enter is typed: OpenCode's command menu settles on what was typed first (measured on 2.1.310). */
/** How often sessions are looked at for the reminder after a stall (`remindStalls`), in ms. */

const ENTER_AFTER = 250
const RESUME_READY_MS = 60_000
const HELD_AFTER = 100
/** How recently a conversation was used for a message to resume it when it is asleep: older unread messages are never unread (`MESSAGES_UNREAD_MS`). */

/** How long a session resumed for a message is given to come to its prompt before what came is typed. */

/**
 * How long a task's new conversation is given to take its brief, and how often that is asked
 * (`startTask`). Two minutes: a computer full of builds takes OpenCode well past the 10 s this was to
 * boot, and a start called failed too early is started again while the first one works. Still bounded,
 * for somebody is to be told that it asks something, and far under the hour the host keeps a task for
 * its report. However late it names the conversation, that is filed under its place then.
 */
export const TASK_WAIT = 120_000
const TASK_EVERY = 250
/**
 * A line sent to a session and taken: how long a sighting of the prompt has to come after the line
 * to count (a status line may still draw the prompt while the turn begins), and how long after the
 * line silence means it is still at its prompt — a line that starts a turn is said to be one at
 * once (its hook or its terminal report), and one that starts none (a command of its own screen) is
 * said as nothing.
 */

/**
 * The one sentence this module ever sends a conversation, and only one that a restart cut off
 * mid-turn (see `recover`): once per interruption, behind the person's setting "Resume
 * conversations cut off by a restart", which is on unless they turned it off.
 */
export const RESUME_LINE = resumeLine()
/** The setting's words, as the page draws them. */
export { RESUME_SETTING }
/** How much of the end of a transcript is read for it. */

/** How long after an Inbox line's `since` a conversation's going to work is still the program's own answer: the agent kit's. */
export { ENGAGED_GRACE } from 'kehikot-agent-kit/run/watch'

/**
 * Why a socket was closed, as a number the page can act on. The sentence
 * beside it is for a person; the number is what decides what is drawn.
 */
export { CLOSED }

/* ------------------------------------------------------------------------ *
 * The fence, as pure functions (see kehikko-terminal/shell.ts for the essays)
 * ------------------------------------------------------------------------ */

/** The first frame a page sends, before anything is started. */
export type Opening = Frame<TaskFields<'prompt'>>

export function opening(raw: unknown, ticket: string = TICKET): Opening | string {
  return parseOpening(raw, ticket, PROGRAM)
}

/* ------------------------------------------------------------------------ *
 * The runs
 * ------------------------------------------------------------------------ */

export interface Run extends ForegroundRun<State, Told, Found, Active, ActiveStatus> {
  /** Invalidate pending context and tool replies even after a switch back. */
  switchVersion?: number
  /**
   * What it waits for while it needs the person (the plugin's PermissionRequest and AskUser): the permission and what it
   * would run on, or the question. Null when OpenCode did not say, and once it moves on (`become`).
   */
  waiting?: Waiting | null
  /** How long after a line sent this `status` has to be said to count (0: said by the program as it changed; `TAKEN_AFTER`: a sighting). */
  statusTaken: number
}

/** The id in `<projectPath>/.kehikot/project.json`, read with the protocol's `readProjectFile`, or null. Never throws. */
export { projectIdAt } from 'kehikot-agent-kit/record/live-files'

/** Whether a run belongs to the project at `root` (the kit's `sameProject`, which says how): the project's id and whether its folder is there, read off this disk. */
export { sameProject } from 'kehikot-agent-kit/record/live-files'

/**
 * The line put on a terminal's first row when a session was resumed without
 * the program having been asked whether it was already running. Dim, one
 * line, and only ever for a copy that cannot be asked.
 */
export { uncheckedLine } from 'kehikot-agent-kit/run/opening'
const uncheckedLine = unchecked

/**
 * Something worth telling a person who is not looking: a session of theirs
 * came to need them, or finished.
 *
 * It is raised here and said by a page, because only a page can speak to a
 * host (the wire is `postMessage`), and it carries no sentence: the page
 * writes one from these fields. What a person wrote — the session's label,
 * the names of the place — is theirs; nothing in it came from a report.
 */
export type { Notice } from 'kehikot-agent-kit/run/live'

/** One session's state, as a feed says it: the agent kit's. */
export type { Stated } from 'kehikot-agent-kit/run/watch'

/**
 * One session as the host's activity list says it (protocol 1.5.0, `activity.set`): the
 * server knows every running session's state, label and place, so it is the one that
 * writes the list, and a page only passes it on. The shape is the protocol's `ActivityItem`.
 */
/**
 * The keys this process gave conversations it placed but does not run (its adopt command, protocol
 * 2.96.0), by key: the project they are in. How `tell_finished` with a `placeToken` (protocol 2.99.0)
 * finds an adopted conversation's record without being told the project. The records are read too.
 */
export const placeEntryFor = singlePlace<Places>(homeOf, attachedIds)

/** A key given to a conversation placed here (here.ts). */

/**
 * The COMPLETE list of the sessions whose state is known, most urgent first: needs you,
 * working, then finished by recency. A session with no state said is not in it. More than
 * 64 are cut from the end (the finished, oldest first). The label is clipped here, since
 * the protocol refuses a long one; a place with more than 16 parts leaves them out and
 * keeps the epic and the kehikko.
 */
const { placedKeys, rememberPlaced, activityRows, currentActivity, recordRows, tellAdopted, tellVouched, tellUnheard } = placedActivity(sessionActivity<Run, Places, CutOff>, {
  PLACE_TOKEN, readPlaces, byToken, tokenFor, homeOf,
  module: ID, sameProject, saidName, endOf, placeEntryFor, placeAt, placeSpace,
  decisionRows, decisionPriority, cutOffWords,
})
export { rememberPlaced, activityRows, recordRows }

/** A turn's end that needs the person, as a notice says it: the event's words, then its own. */
export { noticeAsks } from 'kehikot-agent-kit/serve/session-server'

/** Whether a conversation has had a turn: heard working or finishing, or recorded by the program, which it is from its first prompt on. */
/**
 * What a session waits for, from what the plugin said beside `PermissionRequest` (`tool`, `command`) or `AskUser`
 * (`question`): a few words each, on one line. Null for any other word, or when it said none of them — the item then
 * says it can't tell (the kit's `needsYouDetail`).
 */
export function waitingOf(event: string, said: { get(name: string): string | null }): Waiting | null {
  const word = (name: string) => (said.get(name) ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (event === 'AskUser') return word('question') ? { question: word('question') } : null
  if (event !== 'PermissionRequest' || !word('tool')) return null
  return { permission: { tool: word('tool'), command: word('command') || null } }
}

/** Whether a conversation has had a turn: heard working or finishing, or recorded by the program (the kit's `record/restart`). */
export { hadTurn } from 'kehikot-agent-kit/record/restart'

/** Only the sole attached session can represent a place in the Inbox. */

/** The last `most` bytes of a file, as text. Empty for anything that cannot be read. */

/**
 * A background session that belongs to one of a project's places and that no run here is a view
 * of: the agent kit's (`Unviewed`, run/watch), in the shape the Claude module shares. OpenCode runs
 * none: `active` never lists a `background` kind, so this list stays empty.
 */
export type { Unviewed } from 'kehikot-agent-kit/run/watch'

/** One page's place, as it said it (see `Runs.show`). */
export type { Showing } from 'kehikot-agent-kit/run/opening'

/** Something following along: every change of state, and — when it asked for them — notices. */
export interface Follower extends LiveFollower<Context> {}

/** A session's context, as it is said to a page: the session, and its context or null for none known. */
export interface Metered extends LiveMetered<Context> {}

/** What the feed's `sessions` event says: the project whose record changed, and — from `/kehikot-here` — where which conversation was connected. */
export type { SessionsChanged } from 'kehikot-agent-kit/run/opening'

export interface RunsOptions extends LiveOptions<Program, GuardNeeds['posting']> {
  taskWait?: number
}

export class Runs extends TitledRuns<Run, Places, Context, GuardAnswer | typeof CLEAR, Extract<Opening, { what: 'session' }>> {
  protected readonly titleLimit = LABEL_CHARS
  protected readonly services = { module: ID, token: PLACE_TOKEN, readPlaces, readSettings,
    tokens: { root: projectRoot, placeKey, placeAt, homeOf, byToken, exists: existsSync, readTold },
    files: { headOf, recordRows: (places: Places, projectPath: string, now: number, titles: ReadonlyMap<string, string>) => {
        for (const [id, { limit, ignored }] of Object.entries(places.sessions)) if (limit && limit.until > now && !ignored && !this.limits.of(projectPath, id)) this.limits.set(projectPath, id, limit)

      return recordRows(places, projectPath, now, titles)
    }, mark: markSession, markAll: markSessions, entryOf: placeEntryFor, idsOf: recordedIds, transcript: recordFile, stat: (file: string) => stat(file), cutOffs, lastPrompt, midTurn },
    readKeptGuards, writeKeptGuards, placedKeys, byToken, markSession, tellAdopted, tellVouched, tellUnheard, currentActivity,
    isDetached, homeOf, assign, attach, rejectSwitchedStop: true, subagents: true,  seen: () => [], skipSwitchedDigest: true, freshToken, changeAttachment, learnedSession, isPlaceless, placeEntryFor, removeKit, follow, placeKey, projectRoot, learnSession,
    reserveSwitched: true, switching: (run: Run) => { run.switchVersion = (run.switchVersion ?? 0) + 1 } }
  readonly durable = true as const
  /** When a session asks for news between its tool calls (#558): after the host knocked for its project, or a minute on. */
  readonly between = betweenTools()
  protected readonly program: Program
  /** Who has a run on screen, the pages following along, and what a person's keys and looks do (the kit's `Viewers`, over `viewersPort`). */
  protected readonly viewed: Viewers<Run, Places, Follower, Notice, Showing>
  /** What every session's plugin reported of its context (meter.ts). */
  /** The conversations out of usage, and until when (usage.ts, the kit's `UsageLimits`); kept in the project's record. */
  private readonly limits = new UsageLimits({
    now: () => this.now(),
    changed: () => this.changed(),
    place: (projectPath, id) => {
      const read = readPlaces(projectPath)
      return read.ok ? rowPlace(placeEntryFor(read.value, id)) : undefined
    },
    says: limitWords,
    keep: (projectPath, id, limit) => this.keepLimit(projectPath, id, limit),
  })
  /** Write a conversation's limit in its record, or take it off; one the record does not hold yet is written when it does (`settle`). */
  private keepLimit(projectPath: string, id: string, limit: UsageLimit | null): void {
    markSession(projectPath, id, (entry) => {
      if (entry.limit?.since === limit?.since && entry.limit?.until === limit?.until) return false
      if (limit) entry.limit = limit
      else delete entry.limit
      return true
    })
  }

  /** The tokens of an answer, a compaction (meter.ts) or a usage limit (usage.ts): nothing about the session's state. */
  private heardUse(run: Run, id: string, event: string, usage: Reported | null, limit: LimitSaid): void {
    if (typeof limit === 'number') this.limits.clear(run.projectPath, id, limit)
    else if (limit) this.limits.met(run.projectPath, id, limit.at, limit.until)
    if (event === 'OutOfUsage') return
    if (event === 'Usage' && usage) this.gauges.usage(id, usage, this.now())
    if (event === 'Compacted') this.gauges.compacted(id, this.now())
    if (run.settled === id) void this.meter(run)
  }


  override activity(project: string | null = null) {
    return this.limits.list(super.activity(project), project ?? undefined)
  }
  override endAll() {
    this.limits.end()
    super.endAll()
  }
  private readonly gauges = new Gauges()
  constructor(protected readonly options: RunsOptions) {
    super(options, { prefix: 'opencode', name: 'OpenCode', quiet: QUIET_REST, saidName, noticeAsks, leavingQuestion: run => { run.waiting = null } })
    /* Every conversation is asked of its program in the folder it ran in (the kit's `inFolders`), the project for one with none. */
    this.program = inFolders(options.program ?? PROGRAM, (projectPath, id) => this.folderFor(projectPath, id))
    this.viewed = this.followSessions({ sameProject, root: projectRoot, sight: sighted, took: hadTurn })
    const listing = this.listing(this.program, hostDoors, withOwnDoor, path => extraFolders(readSettings(path).folders, path))
    this.initialize({
      ...this.guardRecord(),
      /* In the session's own folder, for a token this module gives out: none while it is not known. */
      guardsFile: (token) => this.keptGuardsFile(token),
      guarded: (session, token, input, direct, posting) =>
        guard(
          { session, token, call: input, direct, posting },
          {
            ...this.guardOptions(this.program, asked => (this.options.place ?? hostPlace)(asked), this.options.posting),
          },
        ),
      guardsWhat: 'call',
    }, listing, options,
      [options.services, () => keptAt(join(configDirOf(options.configBase), 'work-queue.json')), unguardedHook, writeUnguarded])
  }

  /* ---------------------------------------------------------------- *
   * The context meter, and Compact and Clear
   * ---------------------------------------------------------------- */

  /** A session's context, from what its plugin reported and the cost its record holds. Null when neither says anything. */
  async contextOf(projectPath: string, session: string): Promise<Context | null> {
    if (!this.program.isId(session)) return null
    const recorded = (await this.program.sessions(projectPath, [session]).catch(() => [])).find((one) => one.id === session)
    const live = [...this.runs.values()].some((run) => run.what === 'session' && !run.ended && run.settled === session)
    return contextOf(this.gauges.get(session), recorded?.cost ?? null, live)
  }

  /**
   * Where a run stands, for Compact and Clear (`readiness`) and for a message typed into it
   * (protocol 2.48.0, `DeliveryState`): idle at its prompt, busy with a turn (or a line just sent),
   * asking the person, with text the person typed and has not sent, or not known — with the
   * sentence Compact and Clear say for each.
   */
  standing(run: Run, pendingSubmit = false): { state: DeliveryState; why: string } {
    // Before Enter, the timestamp marks the pending paste, not a previous submission.
    return this.promptStanding(pendingSubmit ? { ...run, prompt: { ...run.prompt, sentAt: -Infinity } } : run)
  }

  protected commandSent(run: Run, which: Command, now: number): void {
    if (which === 'compact' && run.settled) this.gauges.manual(run.settled, now)
  }

  protected override typeAtPrompt(run: Run, text: string, automated = false, report?: ReportSubmission): void {
    const { pty, settled, token, switchVersion } = run
    const held: string[] = []
    run.holding = held
    const current = () => run.holding === held && !run.ended && !run.rested &&
      run.pty === pty && this.runs.get(run.id) === run && run.settled === settled &&
      run.token === token && run.switchVersion === switchVersion && !run.switchedTo &&
      run.status !== 'waiting' && run.state !== 'needs-you' && !run.waiting &&
      (!automated || this.canDeliver(run))
    // The paste may already be visible. Never retry it or send queued keys to a different prompt.
    const uncertain = () => {
      if (run.holding === held) run.holding = null
      run.prompt.chars = Math.max(run.prompt.chars, text.length)
      report?.('unknown')
      this.log('opencode: prompt submission uncertain, no automatic retry')
    }
    try {
      pty.write(text)
    } catch {
      return uncertain()
    }
    setTimeout(() => {
      try {
        if (!current() || this.standing(run, true).state !== 'idle' ||
            (automated && !readSettings(run.projectPath).wakeOnMessages)) return uncertain()
        pty.write('\r')
      } catch {
        return uncertain()
      }
      setTimeout(() => {
        if (current()) this.release(run)
        else if (run.holding === held) run.holding = null
      }, HELD_AFTER).unref?.()
      report?.('submitted')
    }, ENTER_AFTER).unref?.()
  }
  private submit(run: Run, text: string, event: 'typed' | 'reminded', report?: ReportSubmission): void {
    const now = this.now()
    run.prompt = { chars: 0, sentAt: now + ENTER_AFTER }
    run.stirredAt = now
    run.reminder[event](now)
    this.typeAtPrompt(run, pasted(text), true, report)
  }

  /**
   * Type messages (`typedMessages`: Kehikot's frame around each sender's words) into a session's
   * prompt as one bracketed paste and send it, through the pty the person's keys go to, exactly as
   * Compact and Clear are typed. Only at its prompt: OpenCode's Enter during a turn would steer the
   * message into it, and a message never steers a turn. Never into a question on screen or text the
   * person has not sent. False when it cannot be now.
   */
  deliver(key: string, text: string, messages: readonly AgentMessage[] = [], report?: ReportSubmission): boolean {
    const run = this.runOf(key)
    if (!run || run.rested || run.holding || run.settled !== key || !this.canDeliver(run)) return false
    if (!readSettings(run.projectPath).wakeOnMessages) return false
    const state = this.deliveryState(run)
    if (state !== 'idle') return false
    if (!text.trim()) return false
    const session = run.settled
    this.submit(run, text, 'typed', outcome => {
      report?.(outcome)
      if (outcome !== 'submitted') return
      if (session && messages.some(one => one.answerItem)) {
        this.resolve(run.projectPath, session, entry => inboxDecisions(entry, session, messages, this.now()))
      }
      this.log(`opencode: message submitted to ${session}`)
    })
    return true
  }

  /**
   * The reminder after a stall (protocol 2.56.0): for each session this process started and holds
   * the terminal of, when `shouldRemind` says so — the person's "Remind the agent to say how its turn
   * ended" and "Messages wake an idle session" on, its turn ended undeclared a while ago, idle at its
   * prompt, nothing typed or sent by the person since, at most once a turn and never twice without
   * their prompt between — type `TURN_REMINDER` at its prompt, one bracketed paste and Enter, the way
   * a message is. Called on a clock (`REMIND_EVERY`). Returns how many were reminded.
   */
  remindStalls(): number {
    let reminded = 0
    for (const run of this.runs.values()) {
      if (run.what !== 'session' || run.ended || run.rested || run.holding || !this.canDeliver(run)) continue
      const settings = readSettings(run.projectPath)
      const state = this.deliveryState(run)
      const own = run.token !== null && (run.joined === null || run.owned)
      const decided = run.reminder.decide(this.now(), { on: settings.remindTurnEnd, wake: settings.wakeOnMessages, own, state })
      if (!decided.remind) continue
      this.submit(run, TURN_REMINDER, 'reminded', outcome => {
        if (outcome === 'submitted') this.log(`opencode: ${run.settled ?? run.id} reminded once — ${decided.why}`)
      })
      reminded += 1
    }
    return reminded
  }

  /**
   * Resume an asleep session for a message (protocol 2.48.0), the way a place resumes one: opened
   * here with no viewer, and the messages typed in as its first prompt once it is at its prompt.
   * Never one open in another process (`start` refuses it).
   */
  async resumeFor(key: string, text: string, messages: readonly AgentMessage[] = [], report?: ReportSubmission): Promise<boolean> {
    const where = this.asleep.get(key)
    if (!where || this.runOf(key)) return false
    const run = await this.start(where.projectPath, key, {
      what: 'session',
      projectPath: where.projectPath,
      projectId: projectIdAt(where.projectPath),
      place: where.place,
      session: key,
      unwatched: true,
      cols: 120,
      rows: 40,
    })
    if ('code' in run) {
      this.log(`opencode: a message came for ${key}, which could not be resumed — ${run.why}`)
      return false
    }
    this.log(`opencode: a message came for ${key}, asleep; resumed, and it is typed in at its prompt`)
    /* Woken for the question it keeps open: not again for the same one (#694). */
    this.wakes.woke(key)
    const until = this.now() + RESUME_READY_MS
    const version = run.switchVersion
    while (!run.ended && !run.switchedTo && run.switchVersion === version && this.now() < until) {
      if (this.runOf(key) !== run) return false
      if (this.standing(run).state === 'idle') return this.deliver(key, text, messages, report)
      await new Promise((done) => setTimeout(done, 500))
    }
    return false
  }
  /**
   * A new conversation for one of Kehikot's own tasks (protocol 2.88.0, `agent.tasks`): started the
   * way a place starts one (`start`), with no viewer, filed under `place` once OpenCode names it
   * (`settle`, `born`), and fed `brief` as its first prompt.
   *
   * The brief is the first prompt on the command line, which OpenCode puts in its own prompt box and sends
   * once, when it is ready: nothing is typed here, so nothing is ever typed into what it asks first. It has
   * taken it when its plugin named the conversation and OpenCode recorded it, or reported a turn
   * (`hadTurn`). One that has not within the wait is a failure, in words, and goes on running for the person.
   * With no provider connected OpenCode asks for one, does not send the brief and leaves it in the box
   * (README, "A task's first prompt"), so there the person sends it. One that ends first takes the brief
   * with it. An OpenCode without this module's plugin names nothing, and its task is a failure that says so.
   */
  /**
   * The folder a conversation runs in when it is not its project (the kit's `inFolders`): its live run's, else the one
   * its record kept at birth (`folder`), else null — the project, as for every conversation recorded before.
   */
  folderFor(projectPath: string, id: string): string | null {
    for (const run of this.runs.values()) {
      if (run.what === 'session' && !run.switchedTo && (run.settled === id || run.id === id) && run.folder) return run.folder
    }
    return recordedFolder(projectPath, id)
  }

  /**
   * What the plugin of a conversation Kehikot started for a space answers for it: the person's "Permission mode for runs
   * that spaces start" (`spaceRunRule`), or null for their own default. A copy that loads no plugin from the session's
   * folder (`tells`, `configures`) cannot be given it: said in the log, and the run asks as the person's config says.
   */
  private spaceRunOf(mode: string, able: Able): SpaceRunRule | null {
    const rule = spaceRunRule(mode)
    if (rule && !(able.configures && able.tells)) {
      this.log(`opencode: this ${this.program.name} loads no plugin from a session's own folder, so a run for a space asks as your OpenCode config says ("${mode}" is not applied)`)
      return null
    }
    return rule
  }

  async startTask(projectPath: string, place: NamedPlace, brief: string, title: string, given?: string, step?: TaskStep, prepare = false, folder?: string | null, placeless = false): Promise<{ ok: true; session: string } | { ok: false; why: string }> {
    const root = projectRoot(projectPath)
    if (!root.ok) return { ok: false, why: root.error }
    this.know(root.value)
    /* Under the id `start` already answered (protocol 2.99.0): the run is found by it from the start. */
    const run = await this.start(root.value, given ?? this.program.newId(), {
      what: 'session',
      projectPath: root.value,
      projectId: projectIdAt(root.value),
      place,
      session: null,
      unwatched: true,
      /* A value that starts with a dash is not taken for `--prompt`: it would be read as a flag. */
      /* One that only reads is told so first (protocol 2.126.0); its permissions are what hold it. */
      prompt: ((said) => (said.trimStart().startsWith('-') ? `Task: ${said}` : said))(prepare ? `${PREPARE_SAYS.brief}\n\n${brief}` : brief),
      ...(prepare ? { prepare: true as const } : {}),
      task: true,
      ...(placeless ? { placeless: true as const } : {}),
      ...(folder ? { folder } : {}),
      cols: 120,
      rows: 40,
    })
    if ('code' in run) return { ok: false, why: run.why }
    run.title = title
    if (step) run.step = step
    this.taskIds.add(run.id)
    while (this.taskIds.size > 512) this.taskIds.delete(this.taskIds.values().next().value!)
    this.log(`opencode: started ${run.id} in ${root.value} for a task of Kehikot's${title ? ` (${title.slice(0, 80)})` : ''}`)
    const wait = this.options.taskWait ?? TASK_WAIT
    const until = this.now() + wait
    for (;;) {
      const ended = run.ended
      await this.settle(run).catch(() => {})
      if (hadTurn(run)) return { ok: true, session: run.settled ?? run.id }
      if (ended) return { ok: false, why: `${this.program.name} ended before it took the task. Start the task again.` }
      if (this.now() >= until) break
      await new Promise((done) => setTimeout(done, TASK_EVERY))
    }
    this.log(`opencode: ${run.id} has not said within ${Math.round(wait / 1000)} s that it took its task`)
    if (run.secret === null) return { ok: false, why: `This ${this.program.name} does not tell Kehikot what it does (it takes no plugin for one session), so it is not known whether it took the task. Open the conversation and look before starting it again.` }
    return { ok: false, why: `${this.program.name} has not said that it took the task. It may be asking you something first, such as to connect a provider. Open the conversation and answer it; if the task is then still in its prompt box, press Enter to send it. If it ends first, start the task again.` }
  }

  /**
   * A conversation this process holds the terminal of gains a place at once (protocol 2.88.0,
   * `conversations.bring`): what its doors and notes say of its place from now on. False when no
   * run here holds it — it gains the place the next time this module opens it.
   */
  rehome(id: string, place: NamedPlace | null): boolean {
    const run = this.find(id)
    if (!run || run.ended || run.switchedTo) return false
    if (place) {
      run.at = place
      run.key = placeKey(place)
    }
    this.changed()
    return true
  }

  /** Where a conversation this process runs is: what the page shows a task's conversation with (`/api/tasks/view`). */
  taskView(id: string, projectPath: string | null = null): { projectPath: string; projectId: string | null; place: NamedPlace } | null {
    const run = this.find(id)
    if (run && !run.ended && !run.switchedTo) return { projectPath: run.projectPath, projectId: run.projectId ?? null, place: run.at ?? run.place ?? (run.key ? readPlaceKey(run.key) : null) ?? { epic: null, parts: [], kehikko: null } }
    /* Protocol 2.121.0: ANY conversation this module keeps, by its own id — one the record of the project the host's
       greeting names keeps is opened at its place (at no place when it has none), as the place itself would. */
    if (!projectPath) return null
    const root = projectRoot(projectPath)
    const read = root.ok ? readPlaces(root.value) : null
    if (!root.ok || !read?.ok || !recordedIds(read.value).includes(id)) return null
    const home = homeOf(read.value, id)
    const entry = home && Object.hasOwn(read.value.places, home) ? read.value.places[home]! : null
    return { projectPath: root.value, projectId: projectIdAt(root.value), place: entry ? placeOf(entry) : { epic: null, parts: [], kehikko: null } }
  }

  /**
   * A session's own hook asking what it is to be told (`POST /api/context`, see context.ts): its
   * place and the modules on its kehikko at a start, what changed at a prompt — and the
   * conversation filed under the place it was started at when it belongs nowhere yet.
   */
  async context(event: string, session: string, token: string | null, prompt?: string): Promise<HookAnswer | null> {
    if (event === 'PostToolUse') this.called(token, 'post')
    /* A run here whose process starts another conversation (`/clear`, `/resume` in it) follows it now,
       before the conversation is filed and pages are told: from the hook of its own plugin. */
    const run = token && PLACE_TOKEN.test(token) ? [...this.runs.values()].find((one) => one.what === 'session' && !one.ended && one.token === token) : undefined
    if (run && event === 'SessionStart' && this.program.isId(session) && session !== (run.switchedTo ?? run.settled ?? run.id)) await this.moveTo(run, session).catch(() => {})
    const stale = this.staleHook(run, session)
    if (stale()) return null
    const addressed = event === 'UserPromptSubmit' ? this.addressPrompt(session, token, prompt) : null
    const notes = await context(
      { event, session, token },
      {
        program: this.program,
        ...this.hookHistory(),
        current: () => !stale(),
        host: async (asked) => {
          if (stale()) return null
          const answer = await (this.options.place ?? hostPlace)(asked)
          if (stale()) return null
          if (answer?.messages && token) this.received(token, answer.messages)
          return answer
        },
        ...this.hookGuards(this.workQueue),
        between: this.between,
      },
    )
    if (stale()) return null
    return withAddress(notes, addressed)
  }

  /** Where a session's guards are kept on disk: `guards.json` beside its told.json, in its own folder while it runs; none without one. */
  private keptGuardsFile(token: string): string | null {
    const kit = PLACE_TOKEN.test(token) ? this.kitOf(token) : null
    return kit ? join(kit, 'kehikot', 'guards.json') : null
  }

  /**
   * A session's own shell hook (`POST /api/guard`, see `guard.sh` and `guard` in context.ts): what
   * becomes of one command under the guards of the modules placed on its kehikko (the kit's `guard`).
   * Null: run it as written — and so on any error.
   */
  async guard(session: string, token: string | null, call: unknown, direct: boolean, posting?: PostingAsked): Promise<GuardAnswer | typeof CLEAR | null | 'unknown'> {
    // Cached shell rewrites carry KEHIKOT_PLACE, so validate even on a cache hit.
    const run = token ? this.sessions().find(one => one.token === token) : undefined
    const stale = this.staleHook(run, session)
    const refused = { action: 'deny' as const, says: 'Return to the original conversation before using its tools.' }
    if (stale()) return refused
    const said = await this.guards.guard(session, token, call, direct, posting)
    if (stale()) return refused
    /* Asked before a guarded tool runs. A refused one is over already; `unknown` is asked again. */
    if (said !== 'unknown') this.called(token, said && 'action' in said && said.action === 'deny' ? 'post' : 'pre')
    return said
  }

  /** Where what the conversation behind a token was last told is kept: beside its kit while it runs. */
  toldFileOf(token: string): string {
    return join(this.kitOf(token) ?? join(this.options.configBase ?? tmpdir(), 'kehikot-opencode-told'), 'kehikot', 'told.json')
  }

  protected async launchSession(projectPath: string, id: string, reservedToken: string | undefined, asked: Extract<Opening, { what: 'session' }>): Promise<Run | Refusal> {
    const launch = await foregroundLaunch(projectPath, id, asked, {
      ...this.launchOptions(asked.prepare), runs: this, program: this.program, checkFolder, readsOnly,
      missingMode: "it reads no session folder, or has no --agent",
    })
    if ('code' in launch) return launch
    const { file, settled, where, copyOf, unchecked, able, prepare } = launch
    /* Asked to report only when this copy loads a plugin from a per-run folder and there is
       somewhere to report to. Otherwise the session has no state, and everything else is as it was. */
    const { port, tells, secret, projectId } = this.reporting(able, () => randomBytes(24).toString('hex'), projectPath, asked.projectId)
    const { token, doors, present, everywhere, kehikkoSkills } = await this.launchDoors(
      able.configures, projectPath, projectId, settled, reservedToken, asked.place, asked.placeless,
      { tokenFor, freshToken, hostPlace, hostDoors, withOwnDoor, options: this.options, },
    )
    const settings = readSettings(projectPath)
    /* A conversation Kehikot started for a space: its plugin answers its edit questions (never a shell
       command) when the person's "Permission mode for runs that spaces start" says so, at every start and resume. Never one the person opened, and never one that
       only reads (`prepare` wins). */
    const spaceRun = !prepare && (asked.task === true || startedForSpace(projectPath, settled) || (!!settled && this.taskIds.has(settled))) ? this.spaceRunOf(settings.spaceRunMode, able) : null
    /* Its folder (`OPENCODE_CONFIG_DIR`): the doors, the plugin, the skills the person wrote for the
       kehikko and those of every module on it, for this one process, removed with it (skills.ts). */
    /* The folders beside the project the person gave this project's sessions (folders.ts), in its config. */
    const folders = able.configures ? extraFolders(settings.folders, projectPath) : []
    const refused = able.configures ? readRefusedFolders(projectPath) : []
    const kit = able.configures ? await sessionKit(doors, { base: this.options.configBase, fetch: this.options.fetch, log: this.log, token, present, everywhere, kehikkoSkills, settings: { ...settings, folders }, tools: Boolean(able.tools), readOnly: prepare, spaceRun, unguarded: unguardedHook(await this.workQueue.fresh()) }).catch((error: unknown) => {
      this.log(`opencode: the session's folder could not be written — ${error instanceof Error ? error.message : String(error)}`)
      return null
    }) : null
    /* The one sentence this module sends a conversation, once, to one a restart cut off mid-turn
       (`recover`), when the person's setting says so. Sent by the session's plugin once it is up:
       OpenCode's TUI takes no prompt beside `--session`. */
    const line = openedTurn(projectPath, settled, readPlaces, markSession, () => this.now(),
      () => settings.resumeCutOff && kit && tells ? resumeLine(restartOf()) : undefined)
    const args = [
      ...(settled ? this.program.resume(settled) : this.program.fresh(id)),
      /* The project's own choices of model and agent (settings.ts); nothing that widens a permission. */
      /* One that only reads (protocol 2.126.0) runs the plan agent instead of the project's chosen one. */
      ...(able.configures ? (prepare ? withoutAgent(sessionFlags(settings)) : sessionFlags(settings)) : []),
      ...(prepare && this.program.readOnly ? this.program.readOnly() : []),
      /* A task's brief, as its first prompt: OpenCode's TUI takes `--prompt` on its home screen, a new
         session, and sends it (README, "Verified against OpenCode v1.19.5"). Last, so `readPs` stops
         before its words. Never beside `--session`. */
      ...(asked.prompt && !settled ? ['--prompt', asked.prompt] : []),
    ]
    const terminal = await this.localSpawn(file, args, asked, where.cwd, projectPath, this.program.name, kit?.dir ?? null,
      () => ({
        ...this.sessionEnvironment(this.program.environment(), where.env, secret, port, id),
        /* Everything this session is given for its one process: OpenCode reads this folder after
           the person's own configuration, and nothing of theirs is written. */
        ...(kit ? { OPENCODE_CONFIG_DIR: kit.dir } : {}),
        ...(able.tools && kit ? { KEHIKOT_OPENCODE_TOOLS: '1' } : {}),
        ...(line && settled ? { [SAY_ENV.line]: line, [SAY_ENV.to]: settled } : {}),
        ...(secret && settled ? { [OPENED_ENV]: settled } : {}),
      }))
    if ('code' in terminal) return terminal
    const run: Run = {
      ...this.localSession(terminal, {
        id, settled, projectPath, projectId, where, place: asked.place,
        secret, copyOf, unchecked, token, doors, folders, refused, plugin: kit?.dir ?? null,
      }),
      statusTaken: 0,
      ...(asked.prompt && !settled ? { briefed: true as const } : {}),
      ...(prepare ? { prepare: true as const } : {}),
      ...(asked.placeless && !settled ? { placeless: true as const } : {}),
    }
    return this.announce(run, asked.place, {
      refusedLine, uncheckedLine: why => uncheckedLine(this.program.name, why),
      file, tells, skills: kit?.skills.length, line,
    })
  }

  protected follow(run: Run): void {
    this.lifecycle.follow(run)
  }

  /** Ask the program whether this session exists yet, and what it is called; record what it says. */
  async settle(run: Run): Promise<void> {
    if (!(await this.establish(run)) || !run.settled) return
    if (run.title) this.titles.entitle(run.settled, run.title)
    delete run.title
    const session = run.settled
    const known = (await this.program.sessions(run.projectPath, [session])).find((one) => one.id === session)
    if (run.switchedTo || run.settled !== session) return
    const record = readPlaces(run.projectPath)
    const label = this.titled(run.settled, known, record.ok && Object.hasOwn(record.value.sessions, run.settled) ? record.value.sessions[run.settled] : undefined)
    if (run.place) {
      /* Started here: it belongs here from its first moment, with its token. */
      if (this.taskIds.has(run.id)) this.taskIds.add(run.settled)
      const written = born(run.projectPath, run.place, run.settled, run.token, { handle: run.id, label, lastActive: known?.lastActive, ...(run.step ? { step: run.step } : {}), ...(run.prepare ? { prepare: true } : {}), ...(this.taskIds.has(run.id) ? { task: true } : {}), ...(run.placeless || (record.ok && isPlaceless(record.value, run.settled)) ? { placeless: true } : {}), title: this.titles.get(run.settled), folder: run.folder ?? null })
      this.recordedStart(run, written)
    } else {
      note(run.projectPath, run.settled, { label, lastActive: known?.lastActive })
    }
    /* Asked before the record held it. */
    this.finishRecord(run, label)
    const limit = this.limits.of(run.projectPath, run.settled)
    if (limit) this.keepLimit(run.projectPath, run.settled, limit)

  }

  /**
   * The project of the run whose plugin asks about `session` with that run's own secret: what
   * `/kehikot-here` believes without asking anything else (here.ts). The plugin is in the process
   * that holds the conversation, so the conversation is that run's project's. Null otherwise.
   */
  vouch(session: string, secret: string | null): string | null {
    if (!secret || !this.program.isId(session)) return null
    for (const run of this.runs.values()) {
      if (run.what === 'session' && !run.ended && run.secret && sameTicket(secret, run.secret)) return run.projectPath
    }
    return null
  }

  /** A subagent finished: an item when it was research, or said so while it ran (research.ts). */
  private subagentDone(run: Run, agent: string, agentType: string | null, said: string | null): void {
    const started = run.agents.get(agent)
    run.agents.delete(agent)
    /* Only research is a subagent's own item; a decision or a done is about the session's turn, and waits for it. */
    const told = run.told && run.told.event === RESEARCH_COMPLETE_EVENT && started !== undefined && run.told.at >= started ? run.told : null
    if (told) run.told = null
    let found: { event: string; label: string } | null = told ? { event: told.event, label: told.label } : null
    if (!found) {
      const task = taskLine(said)
      if (isResearch({ agentType, task })) found = { event: 'research-complete', label: task || (agentType ? `${agentType} subagent` : 'A subagent') }
    }
    /* Nothing to say, or the person has the session on screen and saw it finish. */
    if (!found || run.ended || run.looking.size > 0) return
    run.found = [...run.found.filter((one) => one.agent !== agent), { agent, ...found, at: this.now() }].slice(-FOUND_MOST)
    this.changed()
  }

  /**
   * The program in a session reported something (see "Told, not read").
   *
   * `session` is the id the pty was started on and `secret` what the report
   * carried. False for anything that is not a running session's own report;
   * the caller answers every such thing the same way, so that what is running
   * cannot be learned by asking.
   */
  heard(session: string, secret: string | null, event: string, thread: string | null = null, agent: { id: string; type: string | null; task?: string | null } | null = null, usage: Reported | null = null, waiting: Waiting | null = null, limit: LimitSaid = null): boolean {
    const run = this.runs.get(session)
    if (!run || run.what !== 'session' || run.ended || !run.secret || !sameTicket(secret, run.secret)) return false
    // A late Stop from the original chat cannot restore a switched terminal.
    const prompt = event === 'SessionStart' || event === 'UserPromptSubmit'
    if (run.settled && thread && thread !== (run.switchedTo ?? run.settled) && this.program.isId(thread) &&
        (prompt || (!run.switchedTo && !['SubagentStart', 'SubagentStop', 'Usage', 'OutOfUsage', 'Compacted'].includes(event)))) {
      void this.moveTo(run, thread).catch(() => {})
    }
    if (run.switchedTo) return true
    /* Not at `PostToolUse` here: the plugin says that word when a permission is answered too, before the tool runs. */
    if (run.token && (event === 'Stop' || event === 'Interrupt')) this.calls.turnOver(run.token)
    if (!WORDS.includes(event)) return true
    /* The tokens of an answer, or a compaction (meter.ts): nothing about the session's state. */
    if (event === 'Usage' || event === 'Compacted' || event === 'OutOfUsage') {
      const id = thread && this.program.isId(thread) ? thread : run.settled
      if (id) this.heardUse(run, id, event, usage, limit)
      return true
    }
    /* A subagent started or finished (research.ts): nothing about the session's own state, and its
       thread is the subagent's, never the conversation's. */
    if (event === 'SubagentStart' || event === 'SubagentStop') {
      if (!agent || !AGENT_ID.test(agent.id)) return true
      if (event === 'SubagentStart') {
        run.agents.set(agent.id, this.now())
        /* Bounded: a subagent whose stop was never heard is forgotten with the oldest. */
        if (run.agents.size > 64) run.agents.delete(run.agents.keys().next().value!)
      } else this.subagentDone(run, agent.id, agent.type && AGENT_TYPE.test(agent.type) ? agent.type : null, agent.task ?? null)
      return true
    }
    /* A new prompt: what the last turn was tagged with, or was about to be, is over. */
    if (event === 'UserPromptSubmit') {
      this.promptBegan(run)
    }
    /* The turn ended: how, by THE RULE (protocol 2.55.0) — what its agent declared, or else a stall.
       OpenCode says nothing at a turn's end of anything set up to wake it (no count of background
       tasks or scheduled wake-ups), so `waking` is null; and it has no refusal of its own (a permission
       is asked of the person, `PermissionRequest`, and a `deny` rule is the person's). */
    if (event === 'Stop') {
      const told = run.told && (TURN_KINDS as readonly string[]).includes(run.told.event) ? { kind: run.told.event as TurnKind, label: run.told.label, choices: run.told.choices } : null
      run.turnEnd = turnEnd({ told, waking: null, folder: run.cwd || run.projectPath })
      if (run.turnEnd.event === DECISION_EVENT) this.questions.askDecision(run, run.turnEnd)
      run.told = null
      run.reminder.ended(this.now(), run.turnEnd.event === STALLED_EVENT)
      this.recordTurn(run, run.turnEnd)
    }
    /* The person pressed Esc: they stopped it themselves, on screen. The plain finished item. */
    if (event === 'Interrupt') {
      run.turnEnd = null
      run.told = null
      run.reminder.ended(this.now(), false)
    }
    /* Which conversation the hook was in: a new one's id, which OpenCode chose (`learnSession`), or
       another one in the same process (`/clear`, `/new`, `/resume` typed in it). */
    if (thread && this.program.isId(thread)) {
      if (!run.settled) {
        learnSession(run.id, thread)
        void this.settle(run).catch(() => {})
      }
    }
    /* Where it is: every word OpenCode's bus or hooks made, and `Ready`, the plugin's word for a
       conversation at its prompt before any turn (OpenCode says nothing then: a session is idle by
       being absent from its status list). Said as it changed, so taken at once. */
    if (Object.hasOwn(WHERE, event) && (!thread || thread === run.settled || !run.settled)) this.statusAt(run, WHERE[event]!, 0)
    /* An approval or its question tool on screen: what it waits for, in OpenCode's words (`waitingOf`). */
    if (event === 'PermissionRequest' || event === 'AskUser') run.waiting = waiting
    const state = this.program.signal(event)
    if (state) this.become(run, state)
    return true
  }

  private staleHook(run: Run | undefined, session: string): () => boolean {
    const version = run?.switchVersion
    return () => !!run && (run.ended || !!run.switchedTo || run.switchVersion !== version ||
      (run.settled !== null && run.settled !== session))
  }

  /** A switched terminal must not fall through to record-based decision handling. */
  switchedToken(token: string): boolean {
    return this.sessions().some(run => run.token === token && run.switchedTo)
  }

  /**
   * Run the vendor's installer, in a pty the person is watching.
   *
   * Reached only from a press in the page — there is no other caller, and
   * nothing at server start, in the MCP door or in a project can get here. It
   * is refused outright while a usable copy is installed, so the socket is
   * not a way to run the installer again at will. The command is said on the
   * first line, exactly as it is run, before any of its output.
   */
  protected readonly lifecycle = this.localTerminal(home,
    () => this.program.installEnvironment(this.program.environment()),
    initial => ({ ...initial, reminder: turnReminder(), statusTaken: 0 }),
  )

}

/* ------------------------------------------------------------------------ *
 * The one set of runs this process has, and the socket in front of it
 * ------------------------------------------------------------------------ */

/**
 * This process's runs, found again by whoever asks.
 *
 * On `globalThis` rather than at module scope, because Vite restarts its dev
 * server IN PROCESS when the config or anything it imports changes, and the
 * restarted server imports this file afresh. A registry at module scope would
 * be a second, empty one, with the first one's sessions still running and
 * nothing left that could find or end them.
 */
/**
 * The projects this module keeps its folder in, asked of the host at start and on a slow clock
 * (`projects.mine`, protocol 2.76.0), each taken in as if a page framed in it had asked (`know`).
 * Without it, after a restart, the asleep conversations of a project nobody has opened since are not
 * listed for delivery, so a message to one waits until the person opens that project. A host too
 * old to answer, or one that does not grant `agents:message`, is asked no more: a project is then
 * known when it is opened, as before.
 */
export const { keptProjects, deliveryOf, theRuns, headless, serveSessions, sessionSockets } = terminalServer<Run, Opening, Runs>(ID, opening, projectRoot, {
  Runs, askedProviders, sweepKits,
  load: () => import('./pty.ts'),
  libraries: terminalLibraries(() => import('@xterm/headless'), () => import('@xterm/addon-serialize')),
})

/** The least a server has to be for this to attach to it (Vite's may be HTTP/2, which is not `http.Server`). */
export interface Upgradable extends UpgradeServer<IncomingMessage, Duplex, Buffer> {}

/** The path the socket answers on. */
export { SOCKET } from 'kehikot-agent-kit/serve/session-server'
