import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { open as openFile, stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'

import { WAITING, placeName as kitPlaceName, saidName } from './names.ts'
import { CLOSED_ORPHANED, ORPHANED, type Top } from 'kehikot-agent-kit/serve/top'
import { inFolders, resumeFolder, startFolder } from 'kehikot-agent-kit/serve/folder'
import { liveState } from 'kehikot-agent-kit/serve/live'
import { QuestionWakes, answersQuestion } from 'kehikot-agent-kit/serve/answer-wake'
import { hadTurn } from 'kehikot-agent-kit/record/restart'
import { placeAnswer } from 'kehikot-agent-kit/page/place'
import { activityPlace, needsYouDetail, needsYouQuestion, type Waiting } from 'kehikot-agent-kit/serve/needs-you'
import { checkFolder } from './runFolder.ts'
import { PROJECT_ID, projectFile, readProjectFile } from 'kehikot-module-protocol'
import { PREPARE_SAYS } from 'kehikot-module-protocol'
import { RESUME_WINDOW_MS, cutOffByRestart, keepsCutOffMark, restartOf, resumeLine } from 'kehikot-module-protocol'
import type { RunSockets } from 'kehikot-module-protocol/run'
import { workFactsOf, askHost, messageDelivery, mintTicket, pasted, sameTicket, watchKnownProjects, type DeliverySession, type KnownProjects, type KnownProjectsOptions, startingHost } from 'kehikot-module-protocol/serve'
import type { DeliveryState, MessageReadResult, RecordedPlaceResult, SessionFacts } from 'kehikot-module-protocol'
import { DECISION_EVENT, wakeMessages, RESEARCH_COMPLETE_EVENT, STALLED_EVENT, TURN_EVENTS, TURN_KINDS, TURN_REMINDER, toldReply, turnEnd, turnQuestion, turnReminder, type ActivityQuestion, type TurnEnd, type TurnKind, type TurnReminder } from 'kehikot-module-protocol'

import { emptyPrompt, promptAfter, typedByPerson, type Prompt } from 'kehikot-agent-kit/page/input'
import { Gauges, contextOf, type Context, type Reported } from './meter.ts'
import { isKehikkoKey, kehikkoOf, placeKey, readPlaceKey, sortedParts, spaceOf, type Kehikko } from './place.ts'
import { readSpace, type SpaceStep } from './spaces.ts'
import { PERSON_FRAME, cutOffs, cutOffWords, lastPrompt, midTurn, type CutOff } from './cutoff.ts'
import { LABEL_CHARS, PROGRAM, WORDS, headOf, home, learnSession, learnedSession, recordFile, type Able, type Active, type ActiveStatus, type Program, type Running, type State } from './program.ts'
import { PLACE_TOKEN, recordedFolder, assign, attach, born, currentAt, listedAt, readsOnly, startedForSpace, byToken, follow, homeOf, isDetached, placeAt, markSession, markSessions, note, projectRoot, readPlaces, readSettings, recordedIds, sighted, stayDetached, passToken, tokenFor, type KeptDecision, type NamedPlace, type PlaceEntry, type Places, type SessionEntry } from './record.ts'
import { decisionReply, endReply, type AnswerWay, type Standing } from 'kehikot-agent-kit/serve/told'
import { readKeptGuards, writeKeptGuards } from './restarted.ts'
import { removeKit, sessionKit, sweepKits, writeUnguarded } from './skills.ts'
import { WorkQueueLookup, askedProviders, keptAt, type FindProviders } from './workQueue.ts'
import { sessionFlags, spaceRunRule, type SpaceRunRule } from './settings.ts'
import { extraFolders } from './folders.ts'

/** The project's flags without its chosen agent (protocol 2.126.0: one that only reads runs the plan agent). */
const withoutAgent = (flags: readonly string[]): string[] => flags.filter((one, i) => one !== '--agent' && flags[i - 1] !== '--agent')
import { configDirOf, freshToken, hostDoors, onStartingHost, withOwnDoor, hostPlace, type DoorsAsked, type HostPlace, type SessionDoor } from './doorConfig.ts'
import { AGENT_ID, AGENT_TYPE, FOUND_MOST, isResearch, taskLine, type Found, type Told } from './research.ts'
import { context, guard, readTold, toldWords, unguardedHook, type GuardAnswer, type HookAnswer, type Said, type Started } from './context.ts'
import type { PlacedGuard } from 'kehikot-module-protocol'
import { ID } from './manifest.ts'
import { stepRecorder } from './stepRecord.ts'
import { betweenTools } from 'kehikot-agent-kit/serve/between-tools'
import type { TurnRecorder } from 'kehikot-agent-kit/record/turns'
import type { AgentTaskStopResult, TaskStep } from 'kehikot-module-protocol'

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

/** How long a connection may stay silent before it has proved itself. */
const MUST_SPEAK_WITHIN = 5_000
/** What the program is told it is running in. */
const TERM = 'xterm-256color'
/** How much of what scrolled past a returning viewer is given back. */
const SCROLLBACK = 5000
/** At most this often is the program asked whether a new session exists yet. */
const SETTLE_EVERY = 2_000
/**
 * How long a session that was never a session is kept once nobody is looking.
 *
 * A place is opened by looking at it, and a new session is started for a
 * place that has none — so picking through the parts of an epic would leave a
 * process behind at every stop. One that nobody has typed a character into
 * and that the program has recorded nothing for holds nothing at all: when
 * its last viewer leaves it is given this long (a page reload is back well
 * inside it) and then ended. It is not a session: anything typed into, and
 * anything that exists, is left to `QUIET_REST`.
 *
 * "Typed" means by a person. What the page's emulator answers the program by
 * itself, and where the pointer is, arrive on the same channel and are not
 * typing (see `input.ts`) — counted as such, every session was typed into a
 * third of a second after it started and none was ever ended.
 */
const UNTOUCHED_GRACE = 20_000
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
/** How often the quiet ones are looked for. */
const REST_EVERY = 60_000
/**
 * How long a session called `working` may print nothing before it is no
 * longer called anything.
 *
 * Measured on 2.1.296, with a stand-in for the model so that a turn could be
 * held open: mid-turn it printed 2834 bytes in 67 writes over ten seconds;
 * the same with its terminal told it had lost focus (3070 in twelve); the
 * same while a tool ran. And a turn interrupted with Esc reported nothing —
 * no `Stop`, and no idle notification in the seventy-five seconds after — and
 * printed nothing either. So two minutes of nothing at all from a session
 * called working means the turn ended without a word, and "unknown" is the
 * true thing to say. It then falls under the silence rule like any session
 * with no state, which is where it would have been before states existed.
 */
const STALE_WORK = 2 * 60_000
/**
 * How often the program is asked what the background sessions this module
 * has a view of are doing, while it has any, and those of every watched
 * project's places while a page follows along (see `watch`, `Unviewed`). For OpenCode the asking
 * is which process was started on each conversation (`active` in program.ts): it is how a
 * run's process is followed to a conversation it moved to, and nothing OpenCode runs is ever a
 * background session to view, so the views' part of this never applies.
 */
const WATCH_EVERY = 7_000
/** The longest wait between two askings after the asking has failed: it doubles up to this. */
const WATCH_MOST = 60_000
/**
 * How many notices one session may raise in a row, and how long until it may
 * raise one more. A session that finishes and, on the prompt queued behind
 * it, stops to ask three seconds later has two things to say and says both;
 * one reporting in a loop says four and then one every quarter of a minute.
 */
const NOTICES_AT_ONCE = 4
const NOTICE_EVERY = 15_000
/** How many notices are held for a page that is not there to take them. The oldest go. */
const NOTICES_HELD = 32
/**
 * How long a page that has just arrived waits before it is handed what was
 * held. A page begins following the moment it loads and puts its session on
 * screen a moment after that; handed over at once, the first thing a person
 * opening the app would be told is that the session in front of them has
 * finished.
 */
const HELD_WAIT = 3_000
/** The environment a report is made from. Read by the session's plugin (`plugin/opencode/kehikot.js`) and by nothing else. */
export const TELL_ENV = { port: 'KEHIKOT_TELL_PORT', secret: 'KEHIKOT_TELL_SECRET', session: 'KEHIKOT_TELL_SESSION' } as const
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
/** A session that still has no first prompt after this many looks is not asked again until it ends. */
const LABEL_TRIES = 8
/** How often a running session's process is asked which conversation it is showing (see `track`). */
const TRACK_EVERY = 10_000

/**
 * How often the context of each session somebody has on screen is looked at again: what its plugin
 * last reported (`Gauges` in meter.ts) and the cost its record holds (one read of OpenCode's
 * database when it changed).
 */
const METER_EVERY = 2_500

/** What Compact and Clear type at the prompt: OpenCode's own slash commands, exactly as a person types them (`/compact`, and `/clear`, an alias of `/new`, in its TUI at v1.19.5). */
export const COMMANDS = { compact: '/compact', clear: '/clear' } as const
export type Command = keyof typeof COMMANDS
/** How long after a command's text its Enter is typed: OpenCode's command menu settles on what was typed first (measured on 2.1.310). */
/** How often sessions are looked at for the reminder after a stall (`remindStalls`), in ms. */
const REMIND_EVERY = 5_000

const ENTER_AFTER = 250
/**
 * How long after the person's last key, unless it sent their line, Kehikot still counts them as typing and
 * types nothing at the prompt (Jalez/kehikko#751): a key on its way to the screen, or one that emptied the
 * line for a moment, is not a free prompt.
 */
export const TYPING_QUIET_MS = 4_000
/** How long after Kehikot's own submit key the person's keys held meanwhile are handed on: its line is taken first, alone. */
const HELD_AFTER = 100
/** How recently a conversation was used for a message to resume it when it is asleep: older unread messages are never unread (`MESSAGES_UNREAD_MS`). */
const ASLEEP_FOR = 24 * 60 * 60_000
/** How long a session resumed for a message is given to come to its prompt before what came is typed. */
const RESUME_READY_MS = 60_000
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
const TAKEN_AFTER = 5_000

/**
 * The one sentence this module ever sends a conversation, and only one that a restart cut off
 * mid-turn (see `recover`): once per interruption, behind the person's setting "Resume
 * conversations cut off by a restart", which is on unless they turned it off.
 */
export const RESUME_LINE = resumeLine()
/** The setting's words, as the page draws them. */
export const RESUME_SETTING = 'Resume conversations cut off by a restart'
/**
 * How recently a conversation recorded before this module kept a "working" mark must have last
 * grown to be judged by its transcript instead (`midTurn`): the update that brought this release
 * ended the sessions the old one held, and only their records say where they were.
 */
const LEGACY_WINDOW = RESUME_WINDOW_MS
/** How far back a conversation's cut-off tasks are told the first time its transcript is read. */
const FIRST_LOOK = 24 * 60 * 60_000
/** How often the transcripts of the watched projects' conversations are read for cut-off work, at most. */
const CUTOFF_EVERY = 20_000
/** How much of the end of a transcript is read for it. */
const CUTOFF_TAIL = 1024 * 1024
/** How long a "resumed after a restart" line stays in the Inbox when nobody opens the conversation. */
const RESUMED_FOR = 24 * 60 * 60_000
/**
 * How long after an Inbox line's `since` a conversation's going to work is still the program's own
 * answer to what the line is about, and not the person. Working that begins later than this is the
 * person's.
 */
export const ENGAGED_GRACE = 30_000

/**
 * What a session is called in OpenCode's own lists, from where it belongs: the agent kit's (`placeName`), the
 * same in every agent module — the project's folder, each step of its space by name, the kehikko.
 */
export function placeName(projectPath: string, place: NamedPlace | null): string {
  if (!place) return kitPlaceName(projectPath, null)
  /* Each step by the name the host said; a host before spaces said only its one part's heading. */
  const space = (place.space ?? spaceOf(place).map((id): { id: string; name?: string } => ({ id }))).map((step, at) => (step.name || at !== 1 || place.parts.length !== 1 || !place.partNames?.[0] ? step : { ...step, name: place.partNames[0] }))
  return kitPlaceName(projectPath, { space, ...(place.kehikkoName ? { kehikkoName: place.kehikkoName } : {}) })
}

/**
 * Why a socket was closed, as a number the page can act on. The sentence
 * beside it is for a person; the number is what decides what is drawn.
 */
export const CLOSED = {
  ended: 4000,
  /** Put away for being quiet with nobody looking: not news, and the page draws nothing for it. */
  rested: 4001,
  installed: 4010,
  notInstalled: 4011,
  refused: 4403,
  missing: 4404,
  silent: 4408,
  /** The session is open in another process that cannot be attached to, and nothing was started. The page asks. */
  elsewhere: 4409,
  /** What a place recorded is a sub-agent's conversation whose parent is not on this computer (the kit's `ORPHANED`). */
  orphaned: CLOSED_ORPHANED,
  /** Ended on a person's press to be resumed in the project's new folder: the page opens it again at once. */
  moved: 4002,
  failed: 4500,
} as const

/* ------------------------------------------------------------------------ *
 * The fence, as pure functions (see kehikko-terminal/shell.ts for the essays)
 * ------------------------------------------------------------------------ */

export interface Fenced {
  ok: boolean
  why: string
}

/** Is this handshake from this module's own page? `Origin` and `Host`, both, against the port actually bound. */
export function fenced(headers: { origin?: string; host?: string }, port: number): Fenced {
  const allowed = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`])
  const origin = headers.origin
  if (!origin) return { ok: false, why: 'That handshake carried no Origin. Every browser sends one, so this did not come from a page.' }
  if (!allowed.has(origin)) return { ok: false, why: `${origin} is not this module's own page, and only its own page may open a session.` }
  const host = headers.host
  if (!host || !allowed.has(`http://${host}`)) {
    return { ok: false, why: `That request asked for host ${host ?? '(none)'}, which is not this module's address.` }
  }
  return { ok: true, why: '' }
}

/** A close reason short enough that closing does not throw: the protocol caps one at 123 BYTES. */
export function sayable(reason: string, limit = 123): string {
  const bytes = Buffer.from(reason, 'utf8')
  if (bytes.length <= limit) return reason
  let cut = limit
  while (cut > 0 && ((bytes[cut] ?? 0) & 0xc0) === 0x80) cut -= 1
  return Buffer.from(bytes.subarray(0, cut)).toString('utf8')
}

/** The first frame a page sends, before anything is started. */
export type Opening =
  | { what: 'install'; cols: number; rows: number }
  | {
      what: 'session'
      projectPath: string
      /**
       * The project's permanent id (protocol 2.1.0, `context.projectId`), when the host sent one.
       * What tells a project whose folder was renamed from another project (`sameProject`).
       */
      projectId?: string | null
      place: NamedPlace
      /** The session to open, or null for a new one. */
      session: string | null
      /**
       * A person, told that the session is open in another process, chose to
       * open a copy anyway. A word and not an argument: the command it leads
       * to is `--resume <id>`, the same as ever. Absent unless it was said.
       */
      copy?: true
      /**
       * The view opens behind another, or on a page the host keeps hidden (`w: false` in the
       * opening frame): nobody is looking at it, so attaching is not a look. Absent: on screen.
       */
      unwatched?: true
      /**
       * The first prompt of a NEW session: a task's brief (`startTask`, protocol 2.88.0
       * `agent.tasks`). Set only by this server, never read off the wire (`opening`): no page can
       * hand a session words to send.
       */
      prompt?: string
      /** Protocol 2.126.0: a new conversation that only reads (a task's `prepare`). One recorded so is held to reading whatever this says (`readsOnly`). */
      prepare?: true
      /**
       * A new conversation Kehikot starts for a space (`startTask`): its plugin answers its edit questions when the
       * person's "Permission mode for runs that spaces start" says so (`spaceRunRule`); never a shell command. One recorded so
       * (`startedForSpace`) is run so at every resume too. Never from a page; never with `prepare`, which wins.
       */
      task?: true
      /**
       * Protocol 2.117.0: the folder a new conversation runs in (a task's `folder`, the space's worktree), checked by
       * `startFolder`. Never from a page. A conversation recorded with one is resumed there whatever this says.
       */
      folder?: string
      cols: number
      rows: number
    }

const size = (raw: unknown, least: number, most: number, otherwise: number) => {
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.min(most, Math.max(least, Math.trunc(n))) : otherwise
}

const SLUG = /^[a-z0-9-]{1,80}$/

/**
 * Which kehikko, off the wire: `{ key }`, `{ id }`, or — as pages older than
 * the key sent it — a bare number, which is an id. `undefined` for anything
 * else. Told apart by the field it came in and never by how it looks: a key
 * may be all digits, and a string is never read as a number here.
 */
function readKehikko(raw: unknown): Kehikko | null | undefined {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number') return Number.isSafeInteger(raw) ? { id: raw } : undefined
  if (typeof raw !== 'object') return undefined
  const said = raw as { key?: unknown; id?: unknown }
  if (said.key !== undefined) return isKehikkoKey(said.key) && said.id === undefined ? { key: said.key } : undefined
  return typeof said.id === 'number' && Number.isSafeInteger(said.id) ? { id: said.id } : undefined
}

/** A place off the wire, or null. Ids and the kehikko's key are checked; the names — the kehikko's, the parts' — are labels and only bounded. */
export function readPlace(raw: unknown): NamedPlace | null {
  if (typeof raw !== 'object' || raw === null) return null
  const said = raw as { epic?: unknown; parts?: unknown; kehikko?: unknown; kehikkoName?: unknown; kehikkoId?: unknown; partNames?: unknown; space?: unknown }
  const epic = said.epic ?? null
  if (epic !== null && (typeof epic !== 'string' || !SLUG.test(epic))) return null
  const parts = said.parts ?? []
  if (!Array.isArray(parts) || parts.length > 200 || parts.some((one) => typeof one !== 'string' || !SLUG.test(one))) return null
  const kehikko = readKehikko(said.kehikko)
  if (kehikko === undefined) return null
  const ids = sortedParts(parts as string[])
  /* Names for the parts, by id: labels like the kehikko's, bounded and never compared. Given in
     any order and for any subset; what comes out is in the order of `parts`. */
  const names = typeof said.partNames === 'object' && said.partNames !== null && !Array.isArray(said.partNames) ? (said.partNames as Record<string, unknown>) : null
  const partNames = names ? ids.map((id) => (Object.hasOwn(names, id) && typeof names[id] === 'string' ? (names[id] as string).slice(0, 120) : '')) : undefined
  return {
    epic,
    parts: ids,
    kehikko,
    kehikkoName: typeof said.kehikkoName === 'string' ? said.kehikkoName.slice(0, 120) : undefined,
    ...(partNames?.some(Boolean) ? { partNames } : {}),
    ...(readSpace(said.space) ? { space: readSpace(said.space) } : {}),
    /* The host's row number, carried only to be written beside a key as a note. */
    ...(kehikko && 'key' in kehikko && typeof said.kehikkoId === 'number' && Number.isSafeInteger(said.kehikkoId) ? { kehikkoId: said.kehikkoId } : {}),
  }
}

/**
 * Read the opening frame, refusing anything that is not one. A string is the
 * sentence to close the socket with. The ticket is compared first, whole and
 * in constant time.
 */
export function opening(raw: unknown, ticket: string = TICKET): Opening | string {
  if (typeof raw !== 'string') return 'The first frame must be text.'
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return 'The first frame must be JSON naming a ticket.'
  }
  if (typeof parsed !== 'object' || parsed === null) return 'The first frame must be a JSON object.'
  const held = parsed as Record<string, unknown>
  if (typeof held.ticket !== 'string' || !sameTicket(held.ticket, ticket)) {
    return 'That did not carry this module’s ticket. Only the page this module serves has it.'
  }
  const cols = size(held.cols, 20, 500, 80)
  const rows = size(held.rows, 5, 200, 24)
  if (held.install === true) return { what: 'install', cols, rows }

  if (typeof held.projectPath !== 'string' || !held.projectPath) return 'A session belongs to a project, and no project was named.'
  const place = readPlace(held.place)
  if (!place) return 'That did not say which place the session is for.'
  const session = held.session ?? null
  if (session !== null && (typeof session !== 'string' || !PROGRAM.isId(session))) return 'That is not a session id.'
  const projectId = typeof held.projectId === 'string' && PROJECT_ID.test(held.projectId) ? held.projectId : null
  return { what: 'session', projectPath: held.projectPath, ...(projectId ? { projectId } : {}), place, session, ...(held.copy === true && session !== null ? { copy: true as const } : {}), ...(held.w === false ? { unwatched: true as const } : {}), cols, rows }
}

/* ------------------------------------------------------------------------ *
 * The runs
 * ------------------------------------------------------------------------ */

/** The least of a pty this file uses, so a test can stand one in. */
export interface Pty {
  pid: number
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(): void
  onData(heard: (chunk: string) => void): unknown
  onExit(heard: (exit: { exitCode: number }) => void): unknown
}

export type Spawn = (
  file: string,
  args: string[],
  options: { cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv },
) => Pty | Promise<Pty>

/** The second emulator: fed what the pty says, asked for the screen when a viewer arrives. */
export interface Screen {
  write(data: string, done?: () => void): void
  resize(cols: number, rows: number): void
  /** The screen and its scrollback, as bytes a fresh emulator can be written. */
  serialize(): string
  dispose(): void
}

/** One socket watching a run. `output` is the program's bytes; `say` is this module's own word. */
export interface Viewer {
  output(data: string): void
  say(message: Record<string, unknown>): void
  close(code: number, reason: string): void
}

export interface Run {
  what: 'session' | 'install'
  /** The id it was opened under. */
  id: string
  /** The id the program recorded it under, once it has recorded anything. */
  settled: string | null
  /**
   * Where the project is NOW: what the record is written in, what the lists compare and what a
   * row says. The folder the program was started in until the project's folder is renamed or moved
   * while it runs; then the new one (`claim`).
   */
  projectPath: string
  /**
   * The folder the program was started in, and so its working directory and the project root it
   * keeps for its whole life. Never changes: after a rename the process goes on in the renamed
   * folder (macOS keeps a running process's directory), but under the old name.
   */
  cwd: string
  /**
   * The folder it was started in when that is not the project (protocol 2.117.0: a task's worktree, kept in the
   * record as `folder`); null or absent for the project. Its `cwd` differs from the project for this reason, not a
   * rename (`runHome`).
   */
  folder?: string | null
  /** The project's permanent id: the host's, or read off `.kehikot/project.json` when it started. Null when neither said. */
  projectId: string | null
  /** Ended by a person to be started again where the project is now (`restartIn`): its viewers are told so. */
  restarting: boolean
  /** The place a new session is recorded for once it exists. */
  place: NamedPlace | null
  /** The place it was last opened from, with the names a person knows it by. For a notice. */
  at: NamedPlace | null
  key: string | null
  label: string
  /** How many times the program has been asked what this session is called. Bounded: some never have a first prompt. */
  asked: number
  /** Started with a task's brief on its command line (`Opening.prompt`): OpenCode holds it until it is sent, and it ends with the process. */
  briefed?: true
  /** That task's title: its conversation's label once OpenCode names it (`settle`). */
  title?: string
  /** Whether a person has typed anything into it. The emulator's own replies do not count (see `input.ts`). */
  touched: boolean
  /** When the program last printed, a person last typed, or the last person looked away: what `QUIET_REST` counts from when nothing is known. */
  stirredAt: number
  /** When the program last printed anything. */
  printedAt: number
  /** When a person last typed into it or last looked away from it: what a finished session's rest is counted from. */
  attendedAt: number
  /** When a person last typed into it, or pressed Compact or Clear for it: 0 for never. A person engaged in it (`engagedAfter`). */
  typedAt: number
  /** What the program last said it is doing, or null when it has said nothing that still holds. */
  state: State | null
  /**
   * What its agent said it finished with `tell_finished` (research.ts), waiting for the turn to end
   * (`Stop`) or for a subagent that ran when it was said to (`SubagentStop`). Null for nothing.
   */
  told: Told | null
  /**
   * How its last turn ended (protocol 2.55.0, `turnEnd`): done, a decision it asked for, or a stall.
   * Its finished item is this, until the next prompt. Null before a turn ended here, and after the
   * person interrupted it (Esc): they were there and stopped it themselves.
   */
  turnEnd: TurnEnd | null
  /**
   * What it waits for while it needs the person (the plugin's PermissionRequest and AskUser): the permission and what it
   * would run on, or the question. Null when OpenCode did not say, and once it moves on (`become`).
   */
  waiting?: Waiting | null
  /** The step of a plan a task was started for (`startTask`, protocol 2.117.0): kept in the record once it is recorded, said beside its place. */
  step?: TaskStep
  /** It only reads (protocol 2.126.0): every start and resume is held to it, and the record keeps it once the conversation is recorded. */
  prepare?: true
  /**
   * The decision its agent asked the person for (`needs-decision`) and they have not answered: an
   * Inbox item of its own, kept through the turns that follow — a module's report or another session's
   * note typed in wakes it and it ends some other way. It goes when the person answers (sends what they typed in
   * the session, or a reply from the Inbox), when the agent asks a newer one, or when they dismiss it. Kept
   * in the record too (`keepDecision`), where it outlives this run.
   */
  decision: (TurnEnd & { at: number }) | null
  /**
   * What the reminder after a stall needs (protocol 2.56.0, `turnReminder`): when its turn ended and
   * how, what the person typed or sent since, and whether it was already reminded (`remindStalls`).
   */
  reminder: TurnReminder
  /** Its subagents running now, by agent id, with when each started (`SubagentStart`). */
  agents: Map<string, number>
  /** Its subagents that finished research, each an Inbox item of its own until the person opens the session. */
  found: Found[]
  /** Since when. Meaningless while `state` is null. */
  stateSince: number
  /**
   * Whether the conversation has had a turn: resumed from a record, or heard working or finishing
   * since it started. A conversation with no turn yet has asked the person nothing, so nothing it
   * reports makes it need them (`needsYou`).
   */
  turned: boolean
  /**
   * Whether a person has had it on screen since its state last changed. A question they have seen
   * is no longer news: the Inbox line goes (`needsYou`), and no notice is handed over late.
   */
  seen: boolean
  /** What a report has to carry to be believed about this run. Null for one that was not asked to report. */
  secret: string | null
  /** How many notices it may still raise, and when that was last true (see `NOTICES_AT_ONCE`). */
  notices: { left: number; at: number }
  /**
   * How many background tasks the program said were still running when its turn last ended: the
   * number from its `Stop` hook and nothing else of it. Above zero, a finished turn is not a finished
   * session, and it is not put away (see `rest`). Zero when it said none, or said nothing.
   */
  background: number
  /**
   * The background session this run is a VIEW of, in the Claude module this file shares its
   * shape with. Always null for OpenCode: it has no background session to attach to.
   */
  joined: Active | null
  /** The other process that had this conversation open when a person chose to open a copy of it here. Null otherwise. */
  copyOf: Active | null
  /** Why the program could not be asked whether the session was running elsewhere before it was resumed. Null when it was asked. */
  unchecked: 'too-old' | 'failed' | null
  /** Put away by `rest`, so that its viewers are told that and not that it ended. */
  rested: boolean
  /** When the program was last asked which conversation this run's process is showing (see `track`). */
  trackedAt: number
  /** The clock on an untouched, unrecorded run nobody is watching (see `UNTOUCHED_GRACE`). */
  idle: ReturnType<typeof setTimeout> | null
  startedAt: number
  pty: Pty
  screen: Screen
  viewers: Set<Viewer>
  /**
   * Viewers that have attached and are waiting for the screen as it stands, each with what the
   * program has said since it asked. The screen is taken from inside the emulator's write queue,
   * so it holds everything said BEFORE the viewer asked and nothing after; what is said after is
   * kept here and sent behind the screen. Without it, output that arrived while the screen was
   * being taken reached neither: the viewer was not yet following, and the screen was already cut.
   */
  joining: Map<Viewer, string[]>
  /**
   * The viewers that have it on screen. A page keeps views of other places
   * mounted behind the one it shows, each with its socket open, so "has a
   * viewer" is not "is being looked at"; the page says which (`look`).
   */
  looking: Set<Viewer>
  ended: boolean
  /**
   * The conversation's place token (protocol 2.4.0), on every Kehikot door it
   * was given; null for a copy that cannot be given doors, and for a view of a
   * background session, which was started elsewhere.
   */
  token: string | null
  /** The doors it was started with, by module id: what "Restart to load …" compares against. */
  doors: SessionDoor[]
  /** Its `--mcp-config` file, removed when the process ends. */
  config: string | null
  /** Its own folder (`sessionKit` in skills.ts: its skills and its context hook), removed when the process ends. */
  plugin: string | null
  /**
   * A conversation this module runs in the background, in the Claude module this file shares its
   * shape with. Always false for OpenCode (see `fresh` in program.ts).
   */
  owned: boolean
  /** The folder its doors file and plugin are kept in while it may be woken (`keptDirOf`). */
  kept: string | null
  /**
   * Where its program last said it was, whatever the turn — at its prompt (`idle`), in a turn
   * (`busy`), waiting for an answer (`waiting`) — and when. Unlike `state`, a session started or
   * resumed and left at its prompt is `idle` here before any turn. Null until it is said.
   */
  status: ActiveStatus | null
  statusAt: number
  /** How long after a line sent this `status` has to be said to count (0: said by the program as it changed; `TAKEN_AFTER`: a sighting). */
  statusTaken: number
  /** When its program was last seen at its prompt: its turn ended, or it was seen `idle`. 0 for never. */
  idleAt: number
  /** What is typed at its prompt and not sent, counted (`promptAfter` in input.ts). */
  prompt: Prompt
  /**
   * The person's keys that came while Kehikot was typing at its prompt (`typeAtPrompt`): held, and handed on
   * after its submit key, so nothing the person types goes out inside Kehikot's line or splits it (#751).
   * Absent or null: nothing is being typed.
   */
  holding?: string[] | null
}

/** A conversation's place, as this module's record says it: what `/api/kehikot/place` answers. */
export interface RecordedPlace {
  conversation: string
  epic: string | null
  parts: string[]
  /** The kehikko's key; null for a place with none, or filed under an older host's row number. */
  kehikko: string | null
  /** The whole space path by ids, root first (`[]` is Root): at every depth, never cut to its depth-2 ancestor (the kit's `placeAnswer`). */
  space: string[]
  /** The step it was started for (protocol 2.124.0): a hint the host checks against its own record of the start. Absent for none. */
  step?: TaskStep
}

export type Refusal = { code: number; why: string; elsewhere?: Elsewhere }

/** The id in `<projectPath>/.kehikot/project.json`, read with the protocol's `readProjectFile`, or null. Never throws. */
export function projectIdAt(projectPath: string): string | null {
  const file = projectFile(projectPath)
  if (!file) return null
  try {
    return readProjectFile(JSON.parse(readFileSync(file, 'utf8')))?.id ?? null
  } catch {
    return null
  }
}

/**
 * Whether a run belongs to the project at `root` (resolved), asked by `id` when the asker knows it.
 *
 * ## A project whose folder is renamed while a session runs
 *
 * The host gives every project a permanent id (protocol 2.1.0) and, after a rename, sends the new
 * folder with the same id. The process keeps running — macOS keeps its working directory through the
 * rename — so the run is still this project's, at a new path. The path alone cannot say so, and a
 * path alone can also be wrong the other way: another project put where an old one was. So:
 *
 *   - both ids known: the ids decide, and nothing else;
 *   - the same folder, with an id missing on one side: the same project, as before ids;
 *   - otherwise only when the run's folder is gone AND the asked folder's `.kehikot/project.json`
 *     names the run's id — the case of an asker that sent no id (an agent through the MCP door, an
 *     older host).
 *
 * Never by string equality alone when both sides have an id.
 */
export function sameProject(
  run: { projectPath: string; projectId: string | null },
  root: string,
  id: string | null = null,
  idAt: (projectPath: string) => string | null = projectIdAt,
  there: (path: string) => boolean = existsSync,
): boolean {
  if (id && run.projectId) return id === run.projectId
  if (run.projectPath === root) return true
  if (!run.projectId) return false
  if (there(run.projectPath)) return false
  return idAt(root) === run.projectId
}

/** The sentence for a session whose project's folder was renamed under it: the run's word to its viewers. */
export function movedWord(run: Pick<Run, 'cwd' | 'projectPath' | 'folder'>): { moved: string | null; cwd: string } {
  return { moved: run.cwd && run.cwd !== runHome(run) ? run.projectPath : null, cwd: run.cwd }
}

/** Where a run belongs: the folder it was started in (a task's worktree), else its project's. */
export const runHome = (run: Pick<Run, 'projectPath' | 'folder'>): string => run.folder ?? run.projectPath

/**
 * Where a session is running that this module did not start, as a page is
 * told it: what the program said, and nothing read off a process table.
 */
export interface Elsewhere {
  kind: Active['kind']
  /** The program's own word for the kind. */
  called: string
  pid: number | null
  cwd: string
  /** Since when, in milliseconds, or null when the program did not say. */
  since: number | null
  name: string
}

export const elsewhereOf = (one: Active): Elsewhere => ({ kind: one.kind, called: one.called, pid: one.pid, cwd: one.cwd, since: one.startedAt, name: one.name })

/**
 * The line put on a terminal's first row when a session was resumed without
 * the program having been asked whether it was already running. Dim, one
 * line, and only ever for a copy that cannot be asked.
 */
export function uncheckedLine(name: string, why: 'too-old' | 'failed'): string {
  const said =
    why === 'too-old'
      ? `This ${name} cannot say whether a conversation is already open somewhere else, so this one was resumed without checking. Update ${name} to have that checked.`
      : `Which process holds this conversation could not be asked (lsof), so it was resumed without checking whether it is open somewhere else.`
  return `\x1b[2m${said}\x1b[0m\r\n`
}

/**
 * Something worth telling a person who is not looking: a session of theirs
 * came to need them, or finished.
 *
 * It is raised here and said by a page, because only a page can speak to a
 * host (the wire is `postMessage`), and it carries no sentence: the page
 * writes one from these fields. What a person wrote — the session's label,
 * the names of the place — is theirs; nothing in it came from a report.
 */
export interface Notice {
  seq: number
  session: string
  state: 'needs-you' | 'finished'
  label: string
  projectPath: string
  epic: string | null
  /** The picked parts by what a person calls them, falling back to their ids. */
  parts: string[]
  kehikko: string
  /** The picked parts' ids, as the place holds them (a press goes by id, never by name). */
  partIds?: string[]
  /** The space the place is, as the host said it (root first), for the notice's words. */
  space?: SpaceStep[]
  /** The kehikko's key, when the place is held by one. */
  kehikkoKey?: string | null
  /** What it needs, when its turn ended needing the person (protocol 2.55.0): "Needs your decision: Merge it?". */
  asks?: string
  at: number
}

/** One session's state, as a feed says it. */
export interface Stated {
  session: string
  state: State | null
  since: number
}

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
const placedKeys = new Map<string, string>()

/** A key given to a conversation placed here (here.ts). */
export function rememberPlaced(token: string, projectPath: string): void {
  placedKeys.delete(token)
  placedKeys.set(token, projectPath)
  while (placedKeys.size > 500) placedKeys.delete(placedKeys.keys().next().value!)
}

export interface ActivityRow {
  id: string
  state: 'working' | 'attention' | 'done'
  label: string
  place?: { epic?: string; parts?: string[]; kehikko?: string; space?: string[] }
  since: number
  detail: string
  /** How pressing it is (protocol 1.7.0): absent is `normal`. */
  priority?: 'urgent' | 'normal' | 'low'
  /**
   * The Inbox event this item is (protocol 2.31.0, research.ts): `research-complete` for a finished
   * turn or subagent that was research. One of the manifest's `events`; absent for none.
   */
  event?: string
  /** A question the agent asked (protocol 2.55.0): a decision. Answered in the session (2.120.0); the Inbox notifies. */
  question?: ActivityQuestion
  /** The session the row is about (protocol 2.120.0): one row per conversation in the Inbox, and where Go to it lands. */
  session?: string
  /** Rows that wait alike are one group (`WAITING`). */
  group?: string
  /**
   * The folder of the project the session runs in (protocol 1.8.0). A session keeps running
   * when the person switches project, and the page framed now is the one that reports it; a
   * host that files by project puts it under its own, and the protocol's client sends a host
   * that does not only the open project's rows, without it.
   */
  project: string
}

/** The protocol's limits (`LIMITS.ACTIVITY_*`), spelled here because the server does not import the client. */
const ACTIVITY_ITEMS = 64
const ACTIVITY_LABEL = 120
const ACTIVITY_DETAIL = 200

const ACTIVITY_STATE = { working: 'working', 'needs-you': 'attention', finished: 'done' } as const
const ACTIVITY_ORDER = { attention: 0, working: 1, done: 2 } as const

const clip = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`)

/**
 * The COMPLETE list of the sessions whose state is known, most urgent first: needs you,
 * working, then finished by recency. A session with no state said is not in it. More than
 * 64 are cut from the end (the finished, oldest first). The label is clipped here, since
 * the protocol refuses a long one; a place with more than 16 parts leaves them out and
 * keeps the epic and the kehikko.
 */
export function activityRows(runs: Iterable<Run>, project: string | null = null, unviewed: Iterable<Unviewed> = [], more: Iterable<ActivityRow> = []): ActivityRow[] {
  const rows: ActivityRow[] = []
  for (const run of runs) {
    if (run.what !== 'session' || run.ended) continue
    /* One project's only, for a follower that asked for one; a page asks for every project's
       and each row says its own (`project`). */
    if (project !== null && !sameProject(run, project)) continue
    /* Its place, always (the kit's `activityPlace`): the space by its whole path, and the kehikko. */
    const placed = activityPlace(run.at)
    const place: NonNullable<ActivityRow['place']> = placed ?? {}
    /* Its subagents' finished research (research.ts): an item each, until the person opens the session. */
    for (const one of run.found ?? []) {
      rows.push({
        id: `${run.settled ?? run.id}:agent:${one.agent}`,
        state: 'done',
        label: clip(one.label.replace(/\s+/g, ' ').trim() || 'Research', ACTIVITY_LABEL),
        ...(Object.keys(place).length > 0 ? { place: { ...place, ...(place.parts ? { parts: [...place.parts] } : {}) } } : {}),
        since: one.at,
        detail: 'a subagent finished',
        event: one.event,
        project: run.projectPath,
      })
    }
    /* How its last turn ended (protocol 2.55.0), once it has: a finished session's item is this. */
    const end = run.state === 'finished' ? endOf(run) : null
    /* A decision it asked for and the person has not answered (`decision`): an item of its own, kept
       whatever its later turns ended with, and while it works on one. */
    if (run.decision) {
      const question = turnQuestion(run.decision, { module: ID, session: run.settled ?? run.id })
      rows.push({
        id: `${run.settled ?? run.id}:decision`,
        state: 'attention',
        label: clip(run.decision.label ?? '', ACTIVITY_LABEL),
        ...(Object.keys(place).length > 0 ? { place: { ...place, ...(place.parts ? { parts: [...place.parts] } : {}) } } : {}),
        since: run.decision.at,
        detail: clip(run.decision.detail, ACTIVITY_DETAIL),
        event: DECISION_EVENT,
        ...(question && run.settled ? { question } : {}),
        session: run.settled ?? run.id,
        project: run.projectPath,
      })
      /* The turn that asked it: that item is the decision's, said once. */
      if (end?.event === DECISION_EVENT) continue
    }
    if (!run.state) continue
    /* A question the person has already seen, or a conversation with no turn yet, is no Inbox line. */
    if (run.state === 'needs-you' && !needsYou(run)) continue
    const state = end ? end.state : ACTIVITY_STATE[run.state]
    const detail = end ? end.detail : run.state === 'needs-you' ? needsYouDetail(run.waiting, placed) : 'working'
    /* A decision (protocol 2.55.0), answered in this session (2.120.0): only for a conversation with an
       id (`settled`), which a session that has had a turn has. */
    /* A decision (protocol 2.55.0), or what it waits for (the kit's `needsYouQuestion`), answered in this session (2.120.0). */
    const question = end && run.settled ? turnQuestion(end, { module: ID, session: run.settled }) : !end && run.settled && run.state === 'needs-you' ? (needsYouQuestion(run.waiting, { module: ID, session: run.settled }) ?? undefined) : undefined
    rows.push({
      id: run.settled ?? run.id,
      state,
      label: clip((end?.label ?? '').replace(/\s+/g, ' ').trim() || saidName({ label: run.label, projectPath: run.projectPath, id: run.settled ?? run.id, started: run.startedAt }), ACTIVITY_LABEL),
      ...(state === 'attention' && !end ? { group: WAITING } : {}),
      ...(Object.keys(place).length > 0 ? { place } : {}),
      since: run.stateSince,
      detail: clip(detail, ACTIVITY_DETAIL),
      ...(end?.event ? { event: end.event } : {}),
      ...(question ? { question } : {}),
      session: run.settled ?? run.id,
      project: run.projectPath,
    })
  }
  /* The background sessions of the project's places that no run here is a view of (`Unviewed`).
     One row per session: a run holding the same session is the one that says it. */
  const said = new Set(rows.map((row) => row.id))
  for (const one of unviewed) {
    if (!one.state || said.has(one.session)) continue
    /* No turn yet, or a question seen before: not news (`needsYou`). */
    if (one.state === 'needs-you' && (!one.turned || one.seen)) continue
    if (project !== null && one.projectPath !== project) continue
    said.add(one.session)
    const placed = activityPlace(one.at)
    const place: NonNullable<ActivityRow['place']> = placed ?? {}
    rows.push({
      id: one.session,
      state: ACTIVITY_STATE[one.state],
      label: clip(saidName({ label: one.label, projectPath: one.projectPath, id: one.session }), ACTIVITY_LABEL),
      ...(one.state === 'needs-you' ? { group: WAITING } : {}),
      ...(Object.keys(place).length > 0 ? { place } : {}),
      since: one.since,
      detail: clip(one.state === 'needs-you' ? needsYouDetail(null, placed) : one.state === 'finished' ? 'turn ended' : 'working', ACTIVITY_DETAIL),
      project: one.projectPath,
    })
  }
  /* What the conversations' records say besides their state: work a restart cut off, one woken after it (`recover`). */
  for (const row of more) {
    if (said.has(row.id) || (project !== null && row.project !== project)) continue
    said.add(row.id)
    rows.push(row)
  }
  rows.sort((a, b) => ACTIVITY_ORDER[a.state] - ACTIVITY_ORDER[b.state] || b.since - a.since || a.id.localeCompare(b.id))
  return rows.slice(0, ACTIVITY_ITEMS)
}

/**
 * What a finished session's item is (protocol 2.55.0): how its turn ended (`turnEnd`), except that a
 * stall the person had on screen as it happened is no news — they saw it stop — and is the plain
 * finished item. A turn this module did not hear end (interrupted by the person, a conversation read
 * back after a restart) is the plain finished item too.
 */
export function endOf(run: Pick<Run, 'turnEnd' | 'seen' | 'looking' | 'background'>): TurnEnd {
  const end = run.turnEnd
  const waking = run.background || 0
  const plain: TurnEnd = { state: 'done', event: null, label: null, detail: waking > 0 ? `turn ended; ${waking} background task${waking === 1 ? '' : 's'} still running` : 'turn ended', asks: null }
  if (!end) return plain
  if (end.event === STALLED_EVENT && (run.seen || run.looking.size > 0)) return plain
  return end
}

/** A turn's end that needs the person, as a notice says it: the event's words, then its own. */
export function noticeAsks(end: TurnEnd): string {
  const says = TURN_EVENTS.find((one) => one.id === end.event)?.says ?? 'Waiting for you'
  return clip(end.label ? `${says}: ${end.label}` : says, ACTIVITY_LABEL)
}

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
export { hadTurn }

/**
 * Whether a session that says it is waiting (`needs-you`) needs the person: it has had a turn — the
 * program asked something in a conversation, never at an empty prompt — and nobody has had it on
 * screen since it began to wait. A conversation with no turn yet never needs anyone, and a question
 * the person has seen is theirs to answer when they choose: the Inbox line goes, and does not come
 * back when they look away. Answering, ending the session and a new state all end it as well.
 */
export function needsYou(run: Pick<Run, 'state' | 'turned' | 'settled' | 'seen' | 'looking'>): boolean {
  return run.state === 'needs-you' && hadTurn(run) && !run.seen && run.looking.size === 0
}

/** The place a conversation's Inbox line goes to: the place it is open at, else the one it belongs to, else the first that lists it. */
export function placeEntryFor(places: Places, id: string): PlaceEntry | null {
  /* The first by key of the few places that name it (`currentAt`, `listedAt`: indexed once per record), never a sort of every place for every conversation. */
  const first = (keys: readonly string[]) => (keys.length ? places.places[[...keys].sort((a, b) => a.localeCompare(b))[0]!]! : null)
  const current = first(currentAt(places, id))
  if (current) return current
  const home = homeOf(places, id)
  if (home && Object.hasOwn(places.places, home)) return places.places[home]!
  return first(listedAt(places, id))
}

/** A place as an Inbox line carries it (`ActivityRow['place']`). */
function rowPlace(entry: PlaceEntry | null): ActivityRow['place'] | undefined {
  if (!entry) return undefined
  /* Only the key of its kehikko is carried. */
  return activityPlace({ ...entry, kehikko: entry.kehikko?.key ? { key: entry.kehikko.key } : null }) ?? undefined
}

/**
 * The Inbox lines a project's record holds besides its sessions' states (see `recover`):
 *
 *  - **`cut-off:<session>`, needs you**: background tasks of the conversation that a restart cut
 *    off, or that failed, as its transcript says (cutoff.ts) — until the person moves the
 *    conversation on, which is a prompt typed in it after them. A dismissed one stays dismissed
 *    until another task is cut off (its `since` is the latest one's).
 *  - **`<session>:decision`, needs you**: the decision its agent asked for and the person has not
 *    answered (`decision`), the same item its run says while it has one.
 *  - **`resumed:<session>`, finished**: the conversation was working when a restart cut it off,
 *    and was woken in the background and told so — until the person has it on screen, or a day.
 */
export function recordRows(places: Places, projectPath: string, now: number): ActivityRow[] {
  const rows: ActivityRow[] = []
  for (const [id, entry] of Object.entries(places.sessions)) {
    if (entry.ignored) continue
    const at = placeEntryFor(places, id)
    const place = rowPlace(at)
    /* Wherever it belongs, and to no place too: the question is the person's until they answer. */
    if (entry.decision) {
      const end = turnEnd({ told: { kind: DECISION_EVENT, label: entry.decision.text }, waking: null })
      rows.push({
        id: `${id}:decision`,
        state: 'attention',
        label: clip(end.label ?? '', ACTIVITY_LABEL),
        ...(place ? { place } : {}),
        since: entry.decision.at,
        detail: clip(end.detail, ACTIVITY_DETAIL),
        event: DECISION_EVENT,
        question: turnQuestion(end, { module: ID, session: id })!,
        session: id,
        project: projectPath,
      })
    }
    if (!at) continue
    const title = saidName({ label: entry.label, projectPath, id, started: Date.parse(entry.added) })
    const open = entry.cutOff?.open ?? []
    if (open.length > 0) {
      const { said, detail } = cutOffWords(open)
      rows.push({
        id: `cut-off:${id}`,
        state: 'attention',
        label: clip(`${title}: ${said}`, ACTIVITY_LABEL),
        ...(place ? { place } : {}),
        since: Math.max(...open.map((one) => one.at)),
        detail: clip(detail, ACTIVITY_DETAIL),
        project: projectPath,
      })
    }
    const resumed = entry.resumed
    const since = resumed ? Date.parse(resumed.at) : NaN
    if (resumed && !resumed.told && Number.isFinite(since) && now - since < RESUMED_FOR) {
      rows.push({
        id: `resumed:${id}`,
        state: 'done',
        label: clip(`${title}: resumed after Kehikot restarted`, ACTIVITY_LABEL),
        ...(place ? { place } : {}),
        since,
        detail: clip('It was working when Kehikot restarted, and was woken in the background and asked to check its background work and carry on.', ACTIVITY_DETAIL),
        project: projectPath,
      })
    }
  }
  return rows
}

/** The last `most` bytes of a file, as text. Empty for anything that cannot be read. */
async function tailOfFile(file: string, most: number): Promise<string> {
  try {
    const handle = await openFile(file, 'r')
    try {
      const { size } = await handle.stat()
      const from = Math.max(0, size - most)
      const buffer = Buffer.alloc(size - from)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, from)
      return buffer.subarray(0, bytesRead).toString('utf8')
    } finally {
      await handle.close()
    }
  } catch {
    return ''
  }
}

/**
 * A background session that belongs to one of a project's places and that no run here is a view
 * of — in the Claude module this file shares its shape with. OpenCode runs none: `active` never
 * lists a `background` kind, so this list stays empty. Its process is not
 * this module's and runs none of its hooks, so what it is doing is what the program says
 * (the program's list of processes — its processes by `--session` in `ps`, `active` in program.ts, which say no state), asked on the same clock as the views (`watch`).
 *
 * Built afresh on every asking from two things and nothing else: what the program says is running,
 * and the project's `places.json` — each place's sessions followed to where the conversation is now
 * (`headOf`). Never written anywhere.
 */
export interface Unviewed {
  /** The session the background process holds. */
  session: string
  /** The project (resolved) whose place holds it. */
  projectPath: string
  /** The place it belongs to: the one whose `current` it is, else the first that lists it. */
  at: NamedPlace
  label: string
  state: State | null
  since: number
  /** Whether it has had a turn (`needsYou`). */
  turned: boolean
  /** A person had it on screen while it was waiting: not news. */
  seen?: boolean
}

/** One page's place, as it said it (see `Runs.show`). */
export interface Showing {
  /** The project, resolved. */
  projectPath: string
  /** The place's key, and the place in words. */
  key: string
  place: NamedPlace
  /** Whether the open kehikko has an OpenCode container: false when the page is framed but its kehikko holds none. */
  onScreen: boolean
  since: number
}

/** How many pages' places are kept at once: a bound on what anything on loopback with the ticket can grow. */
const SHOWING_PAGES = 32

/** A place as `places.json` holds it, as the rest of this file names one. */
export function placeOf(entry: PlaceEntry): NamedPlace {
  const kehikko = kehikkoOf(entry.kehikko)
  return {
    epic: entry.epic,
    parts: [...entry.parts],
    kehikko,
    ...(entry.kehikko?.name ? { kehikkoName: entry.kehikko.name } : {}),
  }
}

/** Something following along: every change of state, and — when it asked for them — notices. */
export interface Follower {
  /** Whether this one can pass a notice on to a host. */
  notices: boolean
  /** The project (resolved) whose sessions its activity list is about; null for every project's. */
  project?: string | null
  state(stated: Stated): void
  notice(notice: Notice): void
  /** The whole activity list, when it changes and once on arrival. */
  activity?(rows: ActivityRow[]): void
  /** A project's record changed under the page: one was reported started, or one was connected (`assigned`). */
  sessions?(project: string, assigned?: { key: string; session: string }): void
  /** A running session's context changed (meter.ts): what the View menu's line for it says. */
  context?(said: Metered): void
}

/** A session's context, as it is said to a page: the session, and its context or null for none known. */
export interface Metered {
  session: string
  context: Context | null
}

/** What the feed's `sessions` event says: the project whose record changed, and — from `/kehikot-here` — where which conversation was connected. */
export interface SessionsChanged {
  project: string
  key?: string
  session?: string
}

export interface RunsOptions {
  spawn: Spawn
  screen: (cols: number, rows: number) => Screen | Promise<Screen>
  program?: Program
  /** How long an untouched, unrecorded session outlives its last viewer. */
  grace?: number
  /** How long a session nobody is looking at may print nothing before it is put away. */
  quiet?: number
  /** How long a session called working may print nothing before it is called nothing. */
  stale?: number
  /** How long a page that has just arrived waits for what was held; 0 hands it over at once. */
  heldWait?: number
  /** The port a report is posted to: this server's own. Null (and before it is known) nothing is asked to report. */
  port?: () => number | null
  /** How often the quiet ones are looked for; null for never, when a test calls `rest` itself. */
  every?: number | null
  /** How often background sessions with a view here are asked about (see `watch`); null for never, when a test calls `watch` itself. */
  watchEvery?: number | null
  /** How often the context of the sessions on screen is looked at again (`METER_EVERY`); null for never, when a test calls `meters` itself. */
  meterEvery?: number | null
  now?: () => number
  log?: (line: string) => void
  /** Asks the host for a session's doors (`hostDoors`); a test stands one in. */
  doors?: (asked: DoorsAsked) => Promise<SessionDoor[] | null>
  /** Asks the host for a session's doors and the modules on its kehikko (`hostPlace`), for what a session is told (context.ts); a test stands one in. */
  place?: (asked: DoorsAsked) => Promise<HostPlace | null>
  /** How a session's skills are fetched from the modules on its kehikko; a test stands one in. */
  fetch?: typeof fetch
  /** Where a session's folder (`OPENCODE_CONFIG_DIR`) is made; this user's temporary folder by default. */
  configBase?: string
  /** The host that started this module (`startingHost`, protocol 2.95.0): every door a session is given is on its stable address. From the start environment by default; a test names one. Null: nobody started it. */
  host?: string | null
  /** Asks the host who provides the work queue (`askedProviders`, protocol 2.81.0); a test stands one in. Absent: none is provided. */
  services?: FindProviders
  /** Adds a step's conversation's turns to the step's record (stepRecord.ts, protocol 2.124.0). Absent: nothing is recorded. */
  recorder?: TurnRecorder | null
  /** How long `startTask` waits for OpenCode to take a task's brief (`TASK_WAIT`); a test gives less. */
  taskWait?: number
}

/**
 * Every run this process holds. A class so that a test can have one of its
 * own with a stand-in pty; the server has exactly one (see `theRuns`).
 */
export class Runs {
  readonly runs = new Map<string, Run>()
  /** What adds a step's conversation's turns to the step's record (stepRecord.ts); null for none. */
  private readonly recorder: TurnRecorder | null
  /** The runs started for a task (`startTask`), by their id and, once known, their conversation's: what `stop` may stop. */
  private readonly taskIds = new Set<string>()
  /** Conversations that only read, by the program's id, from the moment it is known: a resume before the record holds the mark (it is written after the program is asked for the title) is held to reading all the same. */
  private readonly readOnlyIds = new Set<string>()
  /** The guards the host last handed for each session token (protocol 2.61.0), for its shell commands. In memory: a restart asks again. */
  private readonly guardsKept = new Map<string, { at: number; guards: PlacedGuard[] }>()
  /** When a session asks for news between its tool calls (#558): after the host knocked for its project, or a minute on. */
  readonly between = betweenTools()
  /** The work queue the host names (workQueue.ts): what a session is told about handing it heavy work, in its own words. */
  readonly workQueue: WorkQueueLookup
  private readonly program: Program
  private readonly grace: number
  private readonly quiet: number
  private readonly stale: number
  private readonly heldWait: number
  private readonly now: () => number
  private readonly log: (line: string) => void
  /** Opens in flight, by id, so two viewers arriving together get one run and not two. */
  private readonly starting = new Map<string, Promise<Run | Refusal>>()
  /** Pages following along (see `subscribe`). */
  private readonly followers = new Set<Follower>()
  /** Notices no page was there to take, oldest first. */
  private readonly held: Notice[] = []
  /** The message delivery running for this server, when there is one: the host's knock asks it to look now. */
  delivery: { tick(sessions?: readonly string[]): Promise<number> } | null = null
  private noticed = 0
  /** The last activity list handed to each follower, as text, so that only a change is said. */
  private readonly activityIs = new Map<Follower, string>()
  /** Where reports are posted. Set by whoever knows the port this server bound. */
  port: () => number | null
  private readonly watchEvery: number | null
  /** The next asking about background sessions, while one is due (see `watch`). */
  private watchTimer: ReturnType<typeof setTimeout> | null = null
  /** An asking in flight: never two at once. */
  private watchBusy = false
  /** How many askings in a row have failed: the wait doubles with each, and only the first is logged. */
  private watchFailed = 0
  /**
   * The projects (resolved) whose places' background sessions are watched: every project a page or
   * an open has named since this server started. A project is named by the page framed in it, so
   * the background sessions of every epic and part of it are watched, not only those with a view.
   */
  private readonly projects = new Set<string>()
  /** The tokens of those listed only for an answer to their question (`deliverySessions`, `answersQuestion`). */
  readonly answersOnly = new Set<string>()
  /** One wake per question asked, for the asleep conversations listed (the kit's `answer-wake`, Jalez/kehikko#694). In memory. */
  readonly wakes = new QuestionWakes()
  /** The asleep conversations last listed for delivery (`deliverySessions`), by session: where to resume each. */
  private readonly asleep = new Map<string, { projectPath: string; place: NamedPlace }>()
  /** The background sessions of those projects' places that no run here is a view of, by session (see `Unviewed`). */
  private readonly unviewed = new Map<string, Unviewed>()
  /** The state each conversation was last seen in, and since when, by session id (see `entered`). */
  private readonly stated = new Map<string, { state: State; since: number }>()
  /** What each framed page has open, by the page's own id (see `show`). */
  private readonly showing = new Map<string, Showing>()
  /** How many feeds each page has open: what it shows is kept only while one is (see `feeds`). */
  private readonly feeding = new Map<string, number>()
  /** Where each project's places' sessions were followed to, kept while the record and what is running are unchanged. */
  private readonly heads = new Map<string, { stamp: string; heads: Map<string, string> }>()
  /** Each watched project's look at what was cut off while this module was not running (`recover`), once per project. */
  private readonly recovering = new Map<string, Promise<void>>()
  /** The Inbox lines the projects' records hold besides the sessions' states (`recordRows`), by project. */
  private readonly extras = new Map<string, ActivityRow[]>()
  /** What each transcript was when it was last read for cut-off work: its size and time, by project and session. */
  private readonly cutRead = new Map<string, string>()
  /** When the transcripts were last read for cut-off work (`CUTOFF_EVERY`). */
  private cutAt = Number.NEGATIVE_INFINITY
  /** When the person last typed a prompt in each conversation, as its record says (`heardPrompt`), by session. */
  private readonly prompted = new Map<string, number>()
  /**
   * Where each token this process gave out was started — the place a session's hooks speak from
   * (context.ts) before its run exists, and after: a background conversation's is also kept in its
   * kept folder (`writeKeptPlace`), for when this process is another one. The newest few hundred.
   */
  private readonly issued = new Map<string, Started>()
  /** What every session's plugin reported of its context (meter.ts). */
  private readonly gauges = new Gauges()
  /** What each run's viewers were last told of its context and whether Compact and Clear can be pressed. */
  private readonly metered = new WeakMap<Run, string>()

  /** The host that started this module (protocol 2.95.0), or null when nobody did. */
  host(): string | null {
    return this.options.host !== undefined ? this.options.host : startingHost()
  }

  constructor(private readonly options: RunsOptions) {
    /* Every conversation is asked of its program in the folder it ran in (the kit's `inFolders`), the project for one with none. */
    this.program = inFolders(options.program ?? PROGRAM, (projectPath, id) => this.folderFor(projectPath, id))
    this.grace = options.grace ?? UNTOUCHED_GRACE
    this.quiet = options.quiet ?? QUIET_REST
    this.stale = options.stale ?? STALE_WORK
    this.heldWait = options.heldWait ?? HELD_WAIT
    this.port = options.port ?? (() => null)
    this.now = options.now ?? Date.now
    this.log = options.log ?? (() => {})
    this.recorder = options.recorder ?? null
    const every = options.every === undefined ? Math.min(REST_EVERY, this.quiet) : options.every
    if (every !== null) setInterval(() => this.rest(), every).unref?.()
    this.watchEvery = options.watchEvery === undefined ? WATCH_EVERY : options.watchEvery
    const meterEvery = options.meterEvery === undefined ? METER_EVERY : options.meterEvery
    if (meterEvery !== null) setInterval(() => this.meters(), meterEvery).unref?.()
    this.workQueue = new WorkQueueLookup(options.services ?? (async () => []), options.services ? keptAt(join(configDirOf(options.configBase), 'work-queue.json')) : null, this.now)
    /* What a running session's guard hook says when Kehikot is away follows the work queue now named. */
    this.workQueue.onChange((queue) => {
      const line = unguardedHook(queue)
      for (const run of this.runs.values()) if (run.plugin && !run.ended) writeUnguarded(run.plugin, line)
    })
  }

  /** Whether an asking about background sessions is due or under way. */
  get watching(): boolean {
    return this.watchTimer !== null || this.watchBusy
  }

  /** The runs that are views of a background session, still open. */
  private views(): Run[] {
    return [...this.runs.values()].filter((run) => run.what === 'session' && !run.ended && run.joined !== null)
  }

  /**
   * Whether there is anything to ask about: a view of a background session, or a project whose
   * places' background sessions are listed — the latter only while a page follows along, since
   * nothing else reads that list.
   */
  private due(): boolean {
    return this.views().length > 0 || (this.projects.size > 0 && this.followers.size > 0)
  }

  /**
   * Watch the background sessions of this project's places from now on (see `Unviewed`): what
   * every epic and part of it has running in the background is listed, whether or not anybody has
   * a view of it here. Asked at once when it is new, and then on the clock.
   */
  know(projectPath: string): void {
    if (this.projects.has(projectPath)) return
    this.projects.add(projectPath)
    if (!this.recovering.has(projectPath)) {
      this.recovering.set(
        projectPath,
        this.recover(projectPath).catch((error: unknown) => this.log(`opencode: looking for what a restart cut off in ${projectPath} failed — ${error instanceof Error ? error.message : String(error)}`)),
      )
    }
    this.kick()
  }

  /** The look at what a restart cut off in this project, when one was begun (for a test, and for `start`). */
  recovered(projectPath: string): Promise<void> {
    return this.recovering.get(projectPath) ?? Promise.resolve()
  }

  /**
   * What happened in this project's conversations while this module was not running — asked once,
   * when a page or an open first names the project after this process started.
   *
   * ## A conversation a restart cut off mid-turn
   *
   * A OpenCode session started here is a child of this process (see `fresh` in program.ts), so a
   * restart of the module or of Kehikot ends it. Each conversation's record carries `working` while
   * this module sees it working; one still marked and no longer held by any process was cut off.
   * A record from before that mark is judged by its transcript instead: grown in the last half
   * hour, and its last turn not ended (`midTurn`).
   *
   * Each such conversation, at most once per interruption (the mark is cleared first), and never
   * one a person ended here (ending it clears the mark): one Inbox line says its turn was cut off,
   * and — unless the person turned off "Resume conversations cut off by a restart" in this project
   * — the next time its place is opened it is resumed with one sentence of this module's
   * (`RESUME_LINE`, see `start`). OpenCode has no background to wake it in unasked.
   *
   * ## Background work that did not finish
   *
   * Then every conversation's transcript is read for background tasks that were cut off or failed
   * (`readCutOffs`), so what happened while this module was down is told too.
   */
  /** The conversations this process has begun to wake after a restart: each once. */
  private readonly wakingNow = new Set<string>()

  async recover(projectPath: string): Promise<void> {
    const read = readPlaces(projectPath)
    if (!read.ok) return
    /* The ones that may have been cut off first, from the record and their transcripts; the program
       is asked what is running only when there is one. */
    const candidates: [string, PlaceEntry][] = []
    for (const [id, entry] of Object.entries(read.value.sessions)) {
      if (entry.ignored || this.find(id)) continue
      /* Run in the background, its process is not this module's: a restart of this module ended only
         a view of it, never the conversation. Never cut off; a mark kept for one is let go. */
      if (entry.background) {
        if (entry.working) markSession(projectPath, id, (one) => (one.working ? (delete one.working, true) : false))
        continue
      }
      const at = placeEntryFor(read.value, id)
      /* Whether it is still running is asked of the program below, once, for every candidate (protocol 2.110.0). */
      if (at && cutOffByRestart({ running: false, background: entry.background, marked: Boolean(entry.working), legacy: entry.working ? null : await this.legacyOf(projectPath, id, entry) })) candidates.push([id, at])
    }
    const file = candidates.length ? this.program.find().file : null
    const running = file ? await this.running(file) : ({ known: false, why: 'failed' } as const)
    if (file && running.known) {
      const settings = readSettings(projectPath)
      const live = new Set(running.active.map((one) => one.session))
      for (const [id, at] of candidates) {
        if (live.has(id) || this.find(id) || this.wakingNow.has(id)) continue
        /* Two checks of one start can overlap (the project known, and asked again): one wake each. */
        this.wakingNow.add(id)
        /* Once per interruption: the mark goes before anything else is tried. */
        markSession(projectPath, id, (one) => {
          if (!one.working) return false
          delete one.working
          return true
        })
        if (!settings.resumeCutOff) {
          this.log(`opencode: ${id} was working when it was cut off by a restart; not resumed — "${RESUME_SETTING}" is off in ${projectPath}`)
          markSession(projectPath, id, (one) => {
            one.cutOff = { through: one.cutOff?.through ?? this.now(), open: [...(one.cutOff?.open ?? []), { at: this.now(), kind: 'turn' as const, summary: 'Its turn was cut off when Kehikot restarted', tasks: 1 }].slice(-8) }
            return true
          })
          continue
        }
        /* Woken now, in this module's own terminal with nobody watching (protocol 2.110.0): opening it
           with the flag set sends the sentence (`start`), so nobody has to open its place and say
           "continue". If it cannot be opened now, the flag stays and it is told when its place is next
           opened; until then one Inbox line says it was cut off. */
        markSession(projectPath, id, (one) => {
          one.cutOff = { through: one.cutOff?.through ?? this.now(), open: [...(one.cutOff?.open ?? []), { at: this.now(), kind: 'turn' as const, summary: 'Its turn was cut off when Kehikot restarted', tasks: 1 }].slice(-8) }
          one.resumeLine = true
          return true
        })
        /* Not waited on: one slow program to boot must not hold up the rest of this start. */
        void this.start(projectPath, id, {
          what: 'session',
          projectPath,
          projectId: projectIdAt(projectPath),
          place: placeOf(at),
          session: id,
          unwatched: true,
          cols: 120,
          rows: 40,
        })
          .then((woke) => {
            if ('code' in woke) this.log(`opencode: ${id} was working when it was cut off by a restart, and could not be woken now — ${woke.why}; it is told so when its place is next opened`)
            else this.log(`opencode: ${id} was working when it was cut off by a restart — woken in the background and told so`)
          })
          .catch(() => {})
      }
    }
    await this.readCutOffs(projectPath, true)
  }

  /**
   * Whether a conversation recorded before this module kept a `working` mark was cut off mid-turn:
   * never read by this release (no `cutOff`), never run in the background, its transcript grown in
   * the last half hour, and its last turn not ended.
   */
  private async legacyOf(projectPath: string, id: string, entry: SessionEntry): Promise<{ grewAgoMs: number; midTurn: boolean } | null> {
    if (entry.cutOff || entry.background || entry.resumed) return null
    const file = await recordFile(projectPath, id)
    if (!file) return null
    let grewAgoMs: number
    try {
      grewAgoMs = this.now() - (await stat(file)).mtimeMs
    } catch {
      return null
    }
    /* Not read at all when it is older than the window: the rule would say no anyway. */
    if (grewAgoMs > LEGACY_WINDOW) return null
    return { grewAgoMs, midTurn: midTurn(await tailOfFile(file, CUTOFF_TAIL)) }
  }

  /**
   * Read the transcripts of this project's conversations for background tasks that were cut off or
   * failed (cutoff.ts), and keep what is found in the record (`cutOff`): each task once, read up to
   * the last one told; told until the person moves the conversation on. A transcript is read again
   * only when it has grown, and only what is newer than the last one told — the first time, the
   * last day of it. Not more often than `CUTOFF_EVERY` unless `now`.
   */
  async readCutOffs(projectPath: string, now = false): Promise<void> {
    if (!now && this.now() - this.cutAt < CUTOFF_EVERY) return
    if (!now) this.cutAt = this.now()
    const read = readPlaces(projectPath)
    if (!read.ok) return
    const edits = new Map<string, (entry: SessionEntry) => boolean>()
    for (const [id, entry] of Object.entries(read.value.sessions)) {
      /* A conversation the program no longer has is asking nobody anything. */
      if (entry.decision && !(await this.program.settled(projectPath, id, 0))) this.gone.add(id)
      else this.gone.delete(id)
      if (entry.ignored || !placeEntryFor(read.value, id)) continue
      const since = entry.cutOff?.through ?? this.now() - FIRST_LOOK
      const owed = entry.cutOff?.open ?? []
      /* A "resumed after a restart" line still up: it goes once the person is in the conversation. */
      const resumedAt = entry.resumed && !entry.resumed.told ? Date.parse(entry.resumed.at) : Number.NaN
      const pending = owed.length > 0 || Number.isFinite(resumedAt) || entry.decision !== undefined
      let fresh: CutOff[] = []
      const file = await recordFile(projectPath, id)
      if (file) {
        let stamp = ''
        let grown = 0
        try {
          const said = await stat(file)
          stamp = `${said.size}@${said.mtimeMs}`
          grown = said.mtimeMs
        } catch {
          if (!pending) continue
        }
        const key = `${projectPath}\0${id}`
        if (stamp && this.cutRead.get(key) !== stamp) {
          this.cutRead.set(key, stamp)
          if (!(entry.cutOff && grown <= since && !pending)) {
            const tail = await tailOfFile(file, CUTOFF_TAIL)
            fresh = cutOffs(tail).filter((one) => one.at > since)
            this.heardPrompt(id, lastPrompt(tail))
          }
        } else if (!pending) continue
      } else if (!pending) continue
      const open: CutOff[] = [...owed, ...fresh].slice(-8)
      const latest = open.reduce((most, one) => Math.max(most, one.at), 0)
      const dealt = open.length > 0 && this.engagedAfter(projectPath, id, latest, true)
      const told = Number.isFinite(resumedAt) && this.engagedAfter(projectPath, id, resumedAt, false)
      /* Answered in the conversation, as its record says. */
      const answered = entry.decision !== undefined && this.engagedAfter(projectPath, id, entry.decision.at, false, true)
      const next = { through: fresh.reduce((most, one) => Math.max(most, one.at), since), open: dealt ? [] : open }
      const same = JSON.stringify(next) === JSON.stringify(entry.cutOff ?? null)
      if (same && !told && !answered) continue
      if (fresh.length) this.log(`opencode: ${id} — ${fresh.map((one) => one.summary).join('; ')}`)
      if (dealt) this.log(`opencode: ${id} was taken up by the person since it was cut off; its Inbox line goes`)
      if (told) this.log(`opencode: ${id} was taken up by the person since it was resumed; its Inbox line goes`)
      edits.set(id, (one) => {
        let edited = false
        if (!same) {
          one.cutOff = next
          edited = true
        }
        if (answered && one.decision?.at === entry.decision?.at) {
          delete one.decision
          edited = true
        }
        if (told && one.resumed && !one.resumed.told) {
          one.resumed.told = true
          edited = true
        }
        return edited
      })
    }
    const written = markSessions(projectPath, edits)
    if (!written.ok) this.log(`opencode: ${written.error}`)
    this.recount(projectPath)
  }

  /** The newest prompt the person typed in a conversation, as its record says (`lastPrompt`): kept, the newest few thousand. */
  private heardPrompt(id: string, at: number): void {
    if (!Number.isFinite(at) || at <= (this.prompted.get(id) ?? Number.NEGATIVE_INFINITY)) return
    this.prompted.delete(id)
    this.prompted.set(id, at)
    if (this.prompted.size > 4096) this.prompted.delete(this.prompted.keys().next().value!)
  }

  /**
   * Whether the person has been in a conversation since `since`: a prompt in its record after it
   * (`prompted`, where the program's record is read), whichever process the conversation runs in;
   * typing into a terminal of this module that holds it; and, when `working` counts, it going to
   * work later than `ENGAGED_GRACE` after — as a run here, the sweep of what runs elsewhere or the
   * record says. What ends an Inbox line about the conversation that it was there to ask the person
   * to look at. `sent`: only what
   * they sent counts, as the program's record says; what they send in a terminal here is heard by `type`.
   */
  engagedAfter(projectPath: string, id: string, since: number, working: boolean, sent = false): boolean {
    if ((this.prompted.get(id) ?? Number.NEGATIVE_INFINITY) > since) return true
    if (sent) return false
    for (const run of this.runs.values()) {
      if (run.what !== 'session') continue
      if (run.settled !== id && run.id !== id && run.joined?.session !== id) continue
      if (run.typedAt > since) return true
      if (working && run.state === 'working' && run.stateSince > since + ENGAGED_GRACE) return true
    }
    if (!working) return false
    const unviewed = this.unviewed.get(id)
    if (unviewed?.state === 'working' && unviewed.since > since + ENGAGED_GRACE) return true
    const stated = this.stated.get(id) ?? (() => {
      const read = readPlaces(projectPath)
      return read.ok ? read.value.sessions[id]?.stated : undefined
    })()
    return stated?.state === 'working' && stated.since > since + ENGAGED_GRACE
  }

  /** The conversations with a kept question that the program no longer has (`readCutOffs`). */
  private readonly gone = new Set<string>()

  /** The Inbox lines of a project's record, read again; said where they changed. */
  private recount(projectPath: string): void {
    const read = readPlaces(projectPath)
    this.extras.set(projectPath, read.ok ? recordRows(read.value, projectPath, this.now()).filter((row) => !row.id.endsWith(':decision') || !this.gone.has(row.id.slice(0, -9))) : [])
    this.changed()
  }

  /**
   * Keep the record's `working` mark with what a conversation is doing: set when it starts working,
   * gone when its turn ends or it stops for the person. Nothing is said of "no state": that is also
   * what a conversation cut off looks like, and the mark is what tells that apart (`recover`).
   */
  private markWorking(projectPath: string, id: string | null, state: State | null, held = true, waking = 0): void {
    if (!id || state === null) return
    /* Only a conversation whose process this module holds can be cut off by this module stopping:
       one running elsewhere runs on in its own process. */
    /* Working, or its turn ended waiting on its own background work in that same process (protocol 2.110.0). */
    const working = keepsCutOffMark({ held, working: state === 'working', waking: state === 'finished' ? waking : 0 })
    /* A question seen is not news until it is asked again: moving on clears the mark (`saw`). */
    const moved = state !== 'needs-you'
    const written = markSession(projectPath, id, (entry) => {
      let looked = moved && entry.looked !== undefined
      if (looked) delete entry.looked
      /* Working or finishing is a turn: kept (the kit's restart state), so that after a restart a conversation
         that is waiting is known to have had one (`hadTurn`), and an empty one is not "needs you". */
      if (moved && !entry.turned) {
        entry.turned = true
        looked = true
      }
      if (working) {
        if (entry.working) return looked
        entry.working = new Date(this.now()).toISOString()
        return true
      }
      if (!entry.working) return looked
      delete entry.working
      return true
    })
    if (!written.ok) this.log(`opencode: ${written.error}`)
  }

  /** The person has the conversation on screen: its "resumed after a restart" line has been seen, and goes. */
  private toldResumed(run: Run): void {
    const id = run.settled
    if (!id || run.looking.size === 0) return
    if (!(this.extras.get(run.projectPath) ?? []).some((row) => row.id === `resumed:${id}`)) return
    markSession(run.projectPath, id, (entry) => {
      if (!entry.resumed || entry.resumed.told) return false
      entry.resumed.told = true
      return true
    })
    this.recount(run.projectPath)
  }

  /** Ask now, if something is to be asked about and the clock runs, and then keep the clock. */
  private kick(): void {
    if (this.watchEvery === null || this.watchBusy || !this.due()) return
    if (this.watchTimer) clearTimeout(this.watchTimer)
    this.watchTimer = null
    void this.watch().finally(() => this.keepWatching())
  }

  /** Have the next asking due, if there is a view to ask about and none is due or under way. */
  private keepWatching(): void {
    if (this.watchEvery === null || this.watchTimer || this.watchBusy || !this.due()) return
    const wait = this.watchFailed === 0 ? this.watchEvery : Math.min(WATCH_MOST, this.watchEvery * 2 ** Math.min(this.watchFailed, 10))
    this.watchTimer = setTimeout(() => {
      this.watchTimer = null
      void this.watch().finally(() => this.keepWatching())
    }, wait)
    this.watchTimer.unref?.()
  }

  /**
   * Ask the program what each background session this module has a view of is
   * doing (the program's list of processes — its processes by `--session` in `ps`, `active` in program.ts, which say no state), and make that the run's state — so
   * that it is said, listed and noticed exactly as a session that reports is.
   *
   * (In the Claude module a view runs `claude attach`, which runs no hooks; OpenCode has no such
   * view.) Its state is asked, on a clock, for as long as there is a view open, and the clock
   * stops with the last one. One asking at a time. A failed asking changes
   * nothing, waits longer before the next, and is logged once until one works.
   * A session the program no longer lists has no state that still holds.
   */
  async watch(): Promise<void> {
    if (this.watchBusy || (this.views().length === 0 && this.projects.size === 0)) return
    this.watchBusy = true
    try {
      /* When it was asked, not when it answered: a line sent while the asking was under way is not taken by what it says. */
      const asked = this.now()
      const running = await this.running()
      if (!running.known) {
        if (this.watchFailed === 0) this.log(`opencode: could not ask what the background sessions are doing (${running.why === 'too-old' ? 'this copy cannot be asked which process holds a conversation' : 'the asking failed'}) — asking less often until it works`)
        this.watchFailed += 1
        return
      }
      if (this.watchFailed > 0) this.log('opencode: asking what the background sessions are doing works again')
      this.watchFailed = 0
      for (const run of this.views()) {
        /* By its handle as well: after /clear the background session is the same job on a new conversation. */
        const handle = run.joined!.handle
        const listed = running.active.find((one) => one.kind === 'background' && (one.session === run.joined!.session || (handle !== null && one.handle === handle)))
        if (listed && listed.session !== run.joined!.session) await this.movedOn(run, listed, running)
        this.placed(run, listed ?? null, asked)
        this.become(run, listed?.state ?? null)
      }
      /* Where each session this module runs in a terminal of its own is: by its process. */
      for (const run of this.runs.values()) {
        if (run.what !== 'session' || run.ended || run.joined) continue
        const listed = running.active.find((one) => one.pid !== null && one.pid === run.pty.pid)
        if (listed) this.placed(run, listed, asked)
      }
      await this.see(running)
      /* Every watched project on the same clock: each one asked on its own would be held back by the one before it. */
      if (this.projects.size > 0 && this.now() - this.cutAt >= CUTOFF_EVERY) {
        this.cutAt = this.now()
        for (const projectPath of this.projects) await this.readCutOffs(projectPath, true).catch(() => {})
      }
    } finally {
      this.watchBusy = false
    }
  }

  /**
   * The background sessions of every watched project's places that no run here is a view of, from
   * what the program says is running and each project's `places.json` — and nothing else. A place's
   * session is followed to where its conversation is now (`headOf`), since OpenCode carries a
   * conversation on under a new id. A session listed under several places is said once, under the
   * place whose `current` it is, else the first place that lists it. A change of state is said to
   * every follower, and a turn that ended or stopped for the person is noticed as a view's is; one
   * first seen in a state is listed and not noticed, since when it got there is not known.
   */
  private async see(running: Extract<Running, { known: true }>): Promise<void> {
    const background = new Map(running.active.filter((one) => one.kind === 'background').map((one) => [one.session, one]))
    const mine = new Set<string>()
    for (const run of this.runs.values()) {
      if (run.what !== 'session' || run.ended) continue
      mine.add(run.id)
      if (run.settled) mine.add(run.settled)
      if (run.joined) mine.add(run.joined.session)
    }
    const next = new Map<string, Unviewed>()
    if (background.size > 0) {
      for (const projectPath of this.projects) {
        const read = readPlaces(projectPath)
        if (!read.ok) continue
        const places = read.value
        const entries = Object.entries(places.places).sort(([a], [b]) => a.localeCompare(b))
        if (entries.length === 0) continue
        const heads = await this.headsOf(projectPath, places, running)
        /* The place whose current session it is first, then every other place that lists it. */
        const claims: [PlaceEntry, string][] = [
          ...entries.flatMap(([, entry]) => (entry.current ? [[entry, entry.current] as [PlaceEntry, string]] : [])),
          ...entries.flatMap(([, entry]) => entry.sessions.map((id) => [entry, id] as [PlaceEntry, string])),
        ]
        for (const [entry, id] of claims) {
          const head = heads.get(id) ?? id
          const listed = background.get(head)
          if (!listed || mine.has(head) || next.has(head)) continue
          const was = this.unviewed.get(head)
          /* One that waits with no process behind it holds no question any more. */
          const state = listed.state === 'needs-you' && listed.pid === null ? null : (listed.state ?? null)
          next.set(head, {
            session: head,
            projectPath,
            at: placeOf(entry),
            label: listed.name || places.sessions[head]?.label || places.sessions[id]?.label || '',
            state,
            since: state === null ? (was && was.state === null ? was.since : this.now()) : this.entered(projectPath, head, state),
            /* Had a turn as the record keeps it (the kit's restart state), or is called something: something was said in it. */
            turned: Boolean(places.sessions[head]?.turned || places.sessions[head]?.label || places.sessions[id]?.label),
            ...(state === 'needs-you' && places.sessions[head]?.looked ? { seen: true } : {}),
          })
        }
      }
    }
    const before = new Map(this.unviewed)
    const gone = [...before.values()].filter((one) => !next.has(one.session))
    const moved = [...next.values()].filter((one) => (before.has(one.session) ? before.get(one.session)!.state !== one.state : one.state !== null))
    this.unviewed.clear()
    for (const [id, one] of next) this.unviewed.set(id, one)
    for (const one of gone) if (!mine.has(one.session)) this.announce({ session: one.session, state: null, since: this.now() })
    for (const one of moved) {
      this.markWorking(one.projectPath, one.session, one.state, false)
      this.announce({ session: one.session, state: one.state, since: one.since })
      if (before.has(one.session)) this.noticeOf(one)
    }
    /* Said only where the list differs from what a follower was last handed (`changed`). */
    this.changed()
  }

  /**
   * Where each session `places` names is now (`headOf`): asked of the program's records once, and
   * kept until the record or what is running changes — a conversation is carried on only by a
   * process starting on it, which changes what is running.
   */
  private async headsOf(projectPath: string, places: Places, running: Extract<Running, { known: true }>): Promise<Map<string, string>> {
    const ids = recordedIds(places)
    const live = new Set<string>(running.active.map((one) => one.session))
    for (const run of this.runs.values()) if (run.settled) live.add(run.settled)
    const stamp = JSON.stringify([ids, [...live].sort()])
    const kept = this.heads.get(projectPath)
    if (kept?.stamp === stamp) return kept.heads
    const held = new Map((await this.program.sessions(projectPath, ids)).map((one) => [one.id, one]))
    const heads = new Map(ids.map((id) => [id, headOf(id, held, live)]))
    this.heads.set(projectPath, { stamp, heads })
    return heads
  }

  /** Say a session's state to every page following: one this module has no run for. */
  private announce(stated: Stated): void {
    for (const follower of this.followers) follower.state(stated)
  }

  /** A background session nobody has a view of came to need the person, or finished its turn: noticed once. */
  private noticeOf(one: Unviewed): void {
    if (one.state !== 'needs-you' && one.state !== 'finished') return
    /* Not news: no turn yet, or a question seen before (`needsYou`). */
    if (one.state === 'needs-you' && (!one.turned || one.seen)) return
    const at = one.at
    this.noticed += 1
    this.raise({
      seq: this.noticed,
      session: one.session,
      state: one.state,
      label: saidName({ label: one.label, projectPath: one.projectPath, id: one.session }),
      projectPath: one.projectPath,
      epic: at.epic,
      parts: at.parts.map((id, index) => at.partNames?.[index] || id),
      kehikko: at.kehikkoName ?? '',
      partIds: [...at.parts],
      ...(at.space ? { space: at.space } : {}),
      kehikkoKey: at.kehikko && 'key' in at.kehikko ? at.kehikko.key : null,
      at: this.now(),
    })
  }

  /* ---------------------------------------------------------------- *
   * The context meter, and Compact and Clear
   * ---------------------------------------------------------------- */

  /**
   * Where a run's process is, as the program's list of processes said it when it was asked at `at`.
   * This program's list (its processes, `active` in program.ts) says no status: then what the
   * session itself said (`status`) stands, never erased by a list that says nothing.
   */
  private placed(run: Run, listed: Active | null, at: number): void {
    if (!listed?.status) return
    this.where(run, listed.status, TAKEN_AFTER, at)
  }

  /** Where a session says it is (`status`), and when; the meter told when that changes whether Compact and Clear can be pressed. */
  private where(run: Run, status: ActiveStatus, taken: number, at = this.now()): void {
    const before = this.readiness(run)
    run.status = status
    run.statusAt = at
    run.statusTaken = taken
    if (status === 'idle') run.idleAt = Math.max(run.idleAt, at)
    if (this.readiness(run) !== before) void this.meter(run)
  }

  /**
   * A background session this run is a view of is on another conversation now: `/clear` typed in
   * it starts a new one in the same job (the handle stays; the session id is new — measured on
   * 2.1.310). Recorded as the place's session, as `track` does for a session in a terminal here;
   * the conversation it left stays listed, and can be opened again.
   */
  private async movedOn(run: Run, listed: Active, running?: Running): Promise<void> {
    if (!(await this.program.settled(run.projectPath, listed.session, 0))) return
    if (run.joined) run.joined = { ...listed, handle: listed.handle ?? run.joined.handle }
    await this.moveTo(run, listed.session, running)
  }

  /** A session's context, from what its plugin reported and the cost its record holds. Null when neither says anything. */
  async contextOf(projectPath: string, session: string): Promise<Context | null> {
    if (!this.program.isId(session)) return null
    const recorded = (await this.program.sessions(projectPath, [session]).catch(() => [])).find((one) => one.id === session)
    const live = [...this.runs.values()].some((run) => run.what === 'session' && !run.ended && run.settled === session)
    return contextOf(this.gauges.get(session), recorded?.cost ?? null, live)
  }

  /**
   * Why Compact and Clear cannot be pressed for this run now, or null when they can. They are
   * typed at its prompt, so only when its program is waiting there and nothing is typed at it —
   * never into a turn that is under way, a question on screen, or a line the person has not sent.
   * Decided from the newest of what it said of its turn (`state`) and of where it is (`status`),
   * which has to come after the last line sent to it — or be followed by nothing for `TAKEN_AFTER`.
   */
  readiness(run: Run): string | null {
    const stands = this.standing(run)
    return stands.state === 'idle' ? null : stands.why
  }

  /**
   * Where a run stands, for Compact and Clear (`readiness`) and for a message typed into it
   * (protocol 2.48.0, `DeliveryState`): idle at its prompt, busy with a turn (or a line just sent),
   * asking the person, with text the person typed and has not sent, or not known — with the
   * sentence Compact and Clear say for each.
   */
  standing(run: Run): { state: DeliveryState; why: string } {
    if (run.what !== 'session' || run.ended) return { state: 'unknown', why: 'The session is not running.' }
    if (!run.settled) return { state: 'unknown', why: 'Nothing has been said in this conversation yet.' }
    if (run.prompt.chars > 0) return { state: 'typing', why: 'Something is typed at OpenCode’s prompt and not sent. Send it or clear it first.' }
    const said: { at: number; idle: boolean; why: string; taken: number; state: DeliveryState }[] = []
    const busy = 'OpenCode is working. Compact and Clear wait until it is back at its prompt.'
    const asking = 'OpenCode is waiting for an answer on screen.'
    if (run.state !== null) said.push({ at: run.stateSince, idle: run.state === 'finished', why: run.state === 'needs-you' ? asking : busy, taken: 0, state: run.state === 'needs-you' ? 'asks' : 'busy' })
    if (run.status !== null) {
      said.push({ at: run.statusAt, idle: run.status === 'idle', why: run.status === 'waiting' ? asking : run.status === 'shell' ? 'A shell command is running in it.' : busy, taken: run.statusTaken, state: run.status === 'waiting' ? 'asks' : run.status === 'shell' ? 'unknown' : 'busy' })
    }
    const newest = said.sort((a, b) => b.at - a.at)[0]
    if (!newest) return { state: 'unknown', why: 'It is not known yet whether OpenCode is waiting at its prompt.' }
    if (!newest.idle) return { state: newest.state, why: newest.why }
    /* At its prompt since the last line: said after it, or nothing said for a while after it. */
    if (newest.at <= run.prompt.sentAt + newest.taken && this.now() - run.prompt.sentAt < TAKEN_AFTER) return { state: 'busy', why: 'OpenCode has not been seen at its prompt since a line was sent to it.' }
    /* Not what it prints: an idle program redraws when its terminal gains or loses the keyboard (measured), so printing says nothing here. */
    return { state: 'idle', why: '' }
  }

  /** Say a run's context, and whether Compact and Clear can be pressed, to its viewers when it changed — and to `viewer` regardless. */
  private async meter(run: Run, viewer?: Viewer): Promise<void> {
    if (run.what !== 'session' || run.ended) return
    const session = run.settled
    const context = session ? await this.contextOf(run.projectPath, session).catch(() => null) : null
    if (run.ended || run.settled !== session) return
    const said = { session: session ?? run.id, context, ready: this.readiness(run) }
    const text = JSON.stringify(said)
    if (viewer) viewer.say({ meter: said })
    const was = this.metered.get(run)
    if (was === text) return
    this.metered.set(run, text)
    for (const one of run.viewers) if (one !== viewer) one.say({ meter: said })
    const before = was ? (JSON.parse(was) as { session: string; context: Context | null }) : null
    if (!before || before.session !== said.session || JSON.stringify(before.context) !== JSON.stringify(context)) {
      for (const follower of this.followers) follower.context?.({ session: said.session, context })
    }
  }

  /** Look at the context of every session somebody has a view of again. Called on a clock (`METER_EVERY`). */
  meters(): Promise<void[]> {
    return Promise.all([...this.runs.values()].filter((run) => run.what === 'session' && !run.ended && run.viewers.size > 0).map((run) => this.meter(run)))
  }

  /**
   * Compact or Clear, on a person's press in the page: OpenCode's own `/compact` or `/clear`,
   * typed at the session's prompt through the pty the person's keys go to — the attach of a
   * background one — exactly as a person types it. Only when it can be (`readiness`); the reason
   * otherwise. Reached from the page's own socket and nothing else: no door and no MCP tool.
   */
  command(run: Run, which: Command): true | string {
    if (!Object.hasOwn(COMMANDS, which)) return 'That is not something here.'
    const why = this.readiness(run)
    if (why) return why
    const text = COMMANDS[which]
    const now = this.now()
    /* Pressed by the person themself, and sent: it does not hold Kehikot's typing back as their keys would (`typedLately`). */
    run.prompt = { chars: 0, sentAt: now + ENTER_AFTER, sent: true }
    run.touched = true
    run.stirredAt = now
    run.attendedAt = now
    run.typedAt = now
    if (which === 'compact' && run.settled) this.gauges.manual(run.settled, now)
    this.typeAtPrompt(run, text)
    this.log(`opencode: ${text} typed into ${run.settled}, on a person's press in the page`)
    void this.meter(run)
    return true
  }

  /**
   * The sessions a message may be typed into (protocol 2.48.0, `messageDelivery`), keyed by session
   * id. Every run of a session this process started and holds the terminal of — never a view of one
   * started elsewhere (no token, or `joined` and not `owned`) — where it stands (`standing`). And
   * every conversation of a watched project this module gave a token to, used in the last day, with a
   * place, that no run here holds: asleep (put away, or not open since a restart).
   */
  deliverySessions(): DeliverySession[] {
    const out: DeliverySession[] = []
    const held = new Set<string>()
    for (const run of this.runs.values()) {
      if (run.what !== 'session' || run.ended) continue
      const key = run.settled ?? run.id
      held.add(key)
      held.add(run.id)
      if (run.rested) continue
      const settings = readSettings(run.projectPath)
      out.push({
        key,
        token: run.token,
        own: run.token !== null && (run.joined === null || run.owned),
        state: this.deliveryState(run),
        wake: settings.wakeOnMessages,
        act: settings.actOnMessages,
      })
    }
    this.asleep.clear()
    this.answersOnly.clear()
    this.wakes.relist()
    const since = this.now() - ASLEEP_FOR
    for (const projectPath of this.projects) {
      const read = readPlaces(projectPath)
      if (!read.ok) continue
      const settings = readSettings(projectPath)
      for (const [id, entry] of Object.entries(read.value.sessions)) {
        if (held.has(id) || !entry.token || entry.ignored) continue
        const used = Date.parse(entry.lastActive ?? entry.added)
        /* Used longer ago, and asking the person something: listed for their answer alone (`deliveryOf`). */
        if (!Number.isFinite(used) || (used < since && !entry.decision)) continue
        const at = placeEntryFor(read.value, id)
        if (!at) continue
        if (used < since) this.answersOnly.add(entry.token)
        this.asleep.set(id, { projectPath, place: placeOf(at) })
        out.push({
          key: id,
          token: entry.token,
          own: true,
          /* A job waiting at its prompt on the question it asked is typed into once per question (#694, the kit's `answer-wake`). */
          state: this.wakes.state(id, entry.token, entry.decision?.at ?? null, this.unviewed.get(id)),
          wake: settings.wakeOnMessages,
          act: settings.actOnMessages,
        })
      }
    }
    return out
  }

  /** The run that holds a session now, by its id or the id it was opened as. */
  /**
   * Whether the person pressed a key in the last `TYPING_QUIET_MS` that did not send a line (#751): a message
   * or a reminder waits for them to stop, even when the line is empty for a moment. Not Compact and Clear,
   * which are the person's own press.
   */
  private typedLately(run: Run): boolean {
    return !run.prompt.sent && run.typedAt > 0 && this.now() - run.typedAt < TYPING_QUIET_MS
  }

  /** Where a run stands for something Kehikot types into it: `standing`, and `typing` while the person typed a moment ago (`typedLately`). */
  private deliveryState(run: Run): DeliveryState {
    const state = this.standing(run).state
    return (state === 'idle' || state === 'busy') && this.typedLately(run) ? 'typing' : state
  }

  /**
   * Type Kehikot's own line at the prompt and submit it (#751): `text`, then `submit` `ENTER_AFTER` later. The
   * person's keys that come meanwhile are held (`holding`), and handed on `HELD_AFTER` after the submit key, so
   * they begin a line of their own and none of them is sent inside this one. The caller has checked that
   * nothing is at the prompt.
   */
  private typeAtPrompt(run: Run, text: string, submit = '\r'): void {
    run.holding = []
    run.pty.write(text)
    setTimeout(() => {
      if (run.ended) {
        run.holding = null
        return
      }
      run.pty.write(submit)
      setTimeout(() => this.release(run), HELD_AFTER).unref?.()
    }, ENTER_AFTER).unref?.()
  }

  /** Hand on the person's keys held while Kehikot typed (`typeAtPrompt`), in order, as if they came now. */
  private release(run: Run): void {
    const held = run.holding ?? []
    run.holding = null
    if (run.ended) return
    for (const data of held) this.type(run, data)
  }

  private runOf(key: string): Run | null {
    for (const run of this.runs.values()) if (run.what === 'session' && !run.ended && (run.settled === key || run.id === key)) return run
    return null
  }

  /**
   * Type messages (`typedMessages`: Kehikot's frame around each sender's words) into a session's
   * prompt as one bracketed paste and send it, through the pty the person's keys go to, exactly as
   * Compact and Clear are typed. Only at its prompt: OpenCode's Enter during a turn would steer the
   * message into it, and a message never steers a turn. Never into a question on screen or text the
   * person has not sent. False when it cannot be now.
   */
  deliver(key: string, text: string): boolean {
    const run = this.runOf(key)
    if (!run || run.rested) return false
    const state = this.deliveryState(run)
    if (state !== 'idle') return false
    if (!text.trim()) return false
    const now = this.now()
    run.prompt = { chars: 0, sentAt: now + ENTER_AFTER }
    run.stirredAt = now
    run.reminder.typed(now)
    this.typeAtPrompt(run, pasted(text))
    /* A reply the person sent from the Inbox answers it; a module's or another session's note does not. */
    if (text.includes(PERSON_FRAME)) this.answered(run)
    this.log(`opencode: a message came for ${run.settled ?? run.id}, ${state === 'idle' ? 'idle at its prompt' : 'working'}; typed into it`)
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
      if (run.what !== 'session' || run.ended || run.rested) continue
      const settings = readSettings(run.projectPath)
      const state = this.deliveryState(run)
      const own = run.token !== null && (run.joined === null || run.owned)
      const decided = run.reminder.decide(this.now(), { on: settings.remindTurnEnd, wake: settings.wakeOnMessages, own, state })
      if (!decided.remind) continue
      const now = this.now()
      run.prompt = { chars: 0, sentAt: now + ENTER_AFTER }
      run.stirredAt = now
      run.reminder.reminded(now)
      this.typeAtPrompt(run, pasted(TURN_REMINDER))
      this.log(`opencode: ${run.settled ?? run.id} stopped without saying how its turn ended; reminded once — ${decided.why}`)
      reminded += 1
    }
    return reminded
  }

  /**
   * Resume an asleep session for a message (protocol 2.48.0), the way a place resumes one: opened
   * here with no viewer, and the messages typed in as its first prompt once it is at its prompt.
   * Never one open in another process (`start` refuses it).
   */
  async resumeFor(key: string, text: string): Promise<boolean> {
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
    while (!run.ended && this.now() < until) {
      if (this.standing(run).state === 'idle') return this.deliver(run.settled ?? run.id, text)
      await new Promise((done) => setTimeout(done, 500))
    }
    return false
  }

  /** The titles of the tasks started here, by conversation (`entitle`). */
  private readonly titles = new Map<string, string>()

  /** A conversation's label: its program's, except that a task's title stands before its first prompt, the brief. */
  titled(session: string, known: { label: string; firstPrompt?: string } | undefined): string {
    const given = this.titles.get(session)
    return given && (!known?.label || known.label === known.firstPrompt) ? given : (known?.label ?? '')
  }

  /** A task's title as its conversation's label, until its program gives it one of its own. */
  private entitle(session: string, title: string): void {
    const said = title.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, LABEL_CHARS)
    if (!said) return
    this.titles.set(session, said)
    while (this.titles.size > 256) this.titles.delete(this.titles.keys().next().value!)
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
      if (run.what === 'session' && (run.settled === id || run.id === id) && run.folder) return run.folder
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

  async startTask(projectPath: string, place: NamedPlace, brief: string, title: string, given?: string, step?: TaskStep, prepare = false, folder?: string | null): Promise<{ ok: true; session: string } | { ok: false; why: string }> {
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
    if (!run || run.ended) return false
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
    if (run && !run.ended) return { projectPath: run.projectPath, projectId: run.projectId ?? null, place: run.at ?? run.place ?? (run.key ? readPlaceKey(run.key) : null) ?? { epic: null, parts: [], kehikko: null } }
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

  /** Whether the person allowed the session behind a token to act on messages (protocol 2.43.0): its project's setting. */
  actsOnMessages(token: string): boolean {
    const started = this.startedOf(token)
    return started ? readSettings(started.projectPath).actOnMessages : false
  }


  /** The run a session id names — by the id it was opened under or the one it settled as. */
  find(id: string): Run | null {
    for (const run of this.runs.values()) {
      if (run.what === 'session' && (run.id === id || run.settled === id)) return run
    }
    return null
  }

  /**
   * The conversation an id stands for: the handle `start` answered (protocol 2.99.0) is its run's own
   * id, and the conversation's is the one its program gave it. Any other id is itself.
   */
  sessionOf(asked: string): string {
    return this.find(asked)?.settled ?? learnedSession(asked) ?? asked
  }

  /** The sessions running now, oldest first. */
  sessions(): Run[] {
    return [...this.runs.values()].filter((run) => run.what === 'session').sort((a, b) => a.startedAt - b.startedAt)
  }

  /**
   * The conversation a recorded id is to be opened as (`Program.topOf`, the kit's rule): itself, or — for a
   * sub-agent's — the conversation that spawned it, which then takes its place wherever the record names it
   * (`follow`). `orphan` when that conversation is not on this computer.
   */
  private async topOf(projectPath: string, id: string): Promise<Top | null> {
    const top = await this.program.topOf(projectPath, id).catch(() => null)
    if (!top || 'orphan' in top) {
      if (top) this.log(`opencode: ${id} is a sub-agent's conversation and the one that spawned it is not on this computer — nothing was started`)
      return top
    }
    if (top.id === id) return top
    const known = (await this.program.sessions(projectPath, [top.id])).find((one) => one.id === top.id)
    const moved = follow(projectPath, id, top.id, { label: known?.label, lastActive: known?.lastActive })
    if (!moved.ok) this.log(`opencode: ${moved.error}`)
    this.log(`opencode: ${id} is a sub-agent's conversation — opened as the one that spawned it, ${top.id}, which the record now names in its place`)
    return top
  }

  /**
   * Open a session for a viewer: attach to it if it is running, start it if
   * it is not. `session: null` is a new one.
   *
   * A new one is started `fresh` under an id minted here. An id that was
   * ASKED for is opened only if the program holds a record for it on this
   * machine, and then it is `resume`d. One it holds nothing for is refused —
   * whatever `places.json` says about it. That file travels with the project
   * and a transcript does not: the id may be a session on another computer,
   * or one whose transcript has been cleaned away here, and starting the
   * program fresh under it would be a new, empty conversation wearing the
   * old one's id — and, back on the other computer, a clash with the real
   * one.
   */
  async open(asked: Extract<Opening, { what: 'session' }>, viewer: Viewer): Promise<Run | Refusal> {
    const root = projectRoot(asked.projectPath)
    if (!root.ok) return { code: CLOSED.refused, why: root.error }
    const projectPath = root.value
    this.know(projectPath)

    /* A sub-agent's conversation recorded as the place's (the kit's rule, the same in every agent module): never
       resumed by itself but as the conversation that spawned it, which the record is rewritten to; one whose parent
       is not here is said in plain words. */
    if (asked.session && !this.find(asked.session)) {
      const top = await this.topOf(projectPath, asked.session)
      if (top && 'orphan' in top) return { code: CLOSED.orphaned, why: ORPHANED }
      if (top && top.id !== asked.session) {
        viewer.say({ session: top.id })
        asked = { ...asked, session: top.id }
      }
    }

    const running = asked.session ? this.find(asked.session) : null
    if (running) {
      if (!this.claim(running, projectPath, asked.projectId ?? null)) return { code: CLOSED.refused, why: 'That session is running in another project.' }
      this.remember(running, asked.place)
      this.attach(running, viewer, asked.cols, asked.rows, 'attached', !asked.unwatched)
      return running
    }

    const id = asked.session ?? this.program.newId()
    const inFlight = this.starting.get(id)
    const started = inFlight ?? this.start(projectPath, id, asked)
    if (!inFlight) {
      this.starting.set(id, started)
      void started.finally(() => this.starting.delete(id))
    }
    const run = await started
    if ('code' in run) {
      /* Said before the socket closes: a close reason is 123 bytes, and this is what the page asks its person with. */
      if (run.elsewhere) viewer.say({ elsewhere: run.elsewhere, session: id })
      return run
    }
    this.attach(run, viewer, asked.cols, asked.rows, inFlight ? 'attached' : run.joined && !run.owned ? 'background' : run.copyOf ? 'copy' : run.settled ? 'resumed' : 'new', !asked.unwatched)
    return run
  }

  /**
   * Whether `run` is the project's at `root` (`sameProject`), and if it is and the project's folder
   * has moved since, follow it there: what is recorded is written in the new folder from now on,
   * the lists find it there, and its viewers are told that the program is still in the old one.
   * The process is not touched: it is never ended or restarted here.
   */
  claim(run: Run, root: string, id: string | null = null): boolean {
    if (run.what !== 'session' || !sameProject(run, root, id)) return false
    if (!run.projectId && id) run.projectId = id
    if (run.projectPath === root) return true
    this.log(`opencode: the project of ${run.settled ?? run.id} moved from ${run.projectPath} to ${root}; the session runs on, started in ${run.cwd}`)
    run.projectPath = root
    for (const viewer of run.viewers) viewer.say({ session: run.settled ?? run.id, ...movedWord(run) })
    this.changed()
    return true
  }

  /**
   * A conversation this module did not start was reported in a project — by
   * OpenCode's own hooks or its processes by `--session` in `ps`, `active` in program.ts. Recorded as not yet
   * assigned (one this module runs, or one that belongs somewhere, is left as
   * it is), and every page following that project reads its list again.
   */
  sighted(projectPath: string, id: string, via: 'hook' | 'agents', label = ''): boolean {
    if (!this.program.isId(id)) return false
    if ([...this.runs.values()].some((run) => run.id === id || run.settled === id)) return false
    const root = projectRoot(projectPath)
    if (!root.ok) return false
    const before = readPlaces(root.value)
    const written = sighted(root.value, id, via, this.now(), label)
    if (!written.ok) return false
    const was = before.ok ? JSON.stringify(before.value.sessions[id] ?? null) : ''
    if (JSON.stringify(written.value.sessions[id] ?? null) === was) return false
    this.log(`opencode: ${id} was reported started in ${root.value} (${via}); it is listed there as not yet assigned`)
    this.projects.add(root.value)
    this.changed()
    for (const follower of this.followers) if (!follower.project || follower.project === root.value) follower.sessions?.(root.value)
    return true
  }

  /**
   * What a framed page has open, as it says (`POST /api/showing`): its project, the place it
   * stands on, and whether an OpenCode container is on the open kehikko. Kept until the page says
   * otherwise or its last feed closes (`feeds`); what `/kehikot-here` takes as "on screen".
   */
  show(page: string, showing: Omit<Showing, 'since'> | null): boolean {
    if (!showing) {
      this.showing.delete(page)
      return false
    }
    /* Only while the page's feed is open: that is what says the page is there. A page whose feed is
       not open yet says it again as the feed opens; one that has gone leaves nothing behind. */
    if (!this.feeding.has(page)) return false
    while (this.showing.size >= SHOWING_PAGES && !this.showing.has(page)) this.showing.delete(this.showing.keys().next().value!)
    this.showing.set(page, { ...showing, since: this.now() })
    return true
  }

  /**
   * A page's feed opened (`GET /api/feed?page=…`): what it says it shows is kept until the last of
   * its feeds closes. Counted, so that an old connection whose close arrives after the page opened
   * a new one does not forget what the new one said. Returns the close.
   */
  feeds(page: string): () => void {
    this.feeding.set(page, (this.feeding.get(page) ?? 0) + 1)
    let closed = false
    return () => {
      if (closed) return
      closed = true
      const left = (this.feeding.get(page) ?? 1) - 1
      if (left > 0) return void this.feeding.set(page, left)
      this.feeding.delete(page)
      this.showing.delete(page)
    }
  }

  unshow(page: string): void {
    this.showing.delete(page)
  }

  /** The places a page has on screen in this project (resolved), with an OpenCode container there: the latest first, one per place. */
  showingIn(projectPath: string): Showing[] {
    const seen = new Set<string>()
    return [...this.showing.values()]
      .filter((one) => one.onScreen && one.projectPath === projectPath)
      .sort((a, b) => b.since - a.since)
      .filter((one) => (seen.has(one.key) ? false : (seen.add(one.key), true)))
  }

  /**
   * Every page following this project reads its list again: the record changed under it. `assigned`
   * is `/kehikot-here` having connected a conversation to a place: the page on that place puts it on screen.
   */
  told(projectPath: string, assigned?: { key: string; session: string }): void {
    this.changed()
    /* A conversation a run here has already followed to (a `/clear` in it): its page knows from the
       run's own socket, and is not to be switched to it as if it had been connected from elsewhere —
       that would open a second view of the same session. */
    const followed = assigned && [...this.runs.values()].some((run) => run.what === 'session' && !run.ended && run.settled === assigned.session)
    for (const follower of this.followers) if (!follower.project || follower.project === projectPath) follower.sessions?.(projectPath, followed ? undefined : assigned)
  }

  /** The projects this server has been told of (by a page, an open or a report), resolved. */
  knownProjects(): string[] {
    return [...this.projects]
  }

  /** Remember where a token was given out. */
  private issue(token: string, started: Started): void {
    this.issued.delete(token)
    this.issued.set(token, started)
    while (this.issued.size > 500) this.issued.delete(this.issued.keys().next().value!)
  }

  /** Where the conversation behind a token was started: its run, what this process gave out, or its kept folder. Null for a token this module never gave out. */
  startedOf(token: string): Started | null {
    const run = [...this.runs.values()].find((one) => one.what === 'session' && one.token === token && !one.ended)
    const issued = this.issued.get(token)
    if (run) return { projectPath: run.projectPath, projectId: run.projectId, place: issued && placeKey(issued.place) === run.key ? issued.place : (run.at ?? run.place ?? issued?.place)! }
    return issued ?? null
  }

  /** The names of the doors the conversation behind a token was started with, when known. */
  doorNamesOf(token: string): string[] | null {
    const run = [...this.runs.values()].find((one) => one.what === 'session' && one.token === token && !one.ended)
    return run?.doors.length ? run.doors.map((door) => door.name) : null
  }

  /** The skills folder of the session behind a token, while it runs: what its context lists. */
  kitOf(token: string): string | null {
    return [...this.runs.values()].find((one) => one.what === 'session' && one.token === token && !one.ended)?.plugin ?? null
  }

  /**
   * A session's own hook asking what it is to be told (`POST /api/context`, see context.ts): its
   * place and the modules on its kehikko at a start, what changed at a prompt — and the
   * conversation filed under the place it was started at when it belongs nowhere yet.
   */
  async context(event: string, session: string, token: string | null): Promise<HookAnswer | null> {
    /* A run here whose process starts another conversation (`/clear`, `/resume` in it) follows it now,
       before the conversation is filed and pages are told: from the hook of its own plugin. */
    const run = token && PLACE_TOKEN.test(token) ? [...this.runs.values()].find((one) => one.what === 'session' && !one.ended && one.token === token) : undefined
    if (run && event === 'SessionStart' && this.program.isId(session) && session !== (run.settled ?? run.id)) await this.moveTo(run, session).catch(() => {})
    return context(
      { event, session, token },
      {
        program: this.program,
        startedOf: (one) => this.startedOf(one),
        host: (asked) => (this.options.place ?? hostPlace)(asked),
        doorsOf: (one) => this.doorNamesOf(one),
        toldFile: (one) => this.toldFileOf(one),
        kitOf: (one) => this.kitOf(one),
        told: (projectPath, assigned) => this.told(projectPath, assigned),
        log: this.log,
        later: (run, ms) => setTimeout(run, ms).unref?.(),
        keepGuards: (one, guards) => this.keepGuards(one, guards),
        keptGuards: (one) => this.keptGuards(one),
        workQueue: () => this.workQueue.fresh(),
        spacesTree: (project) => askHost('spaces.tree', {}, { module: ID, project }).then((asked) => (asked.ok ? asked.data.tree : null)),
        between: this.between,
      },
    )
  }

  private keepGuards(token: string, guards: PlacedGuard[]): void {
    const before = this.guardsKept.get(token)
    this.guardsKept.delete(token)
    this.guardsKept.set(token, { at: Date.now(), guards })
    /* Bounded: the oldest tokens go first. */
    while (this.guardsKept.size > 256) this.guardsKept.delete(this.guardsKept.keys().next().value!)
    /* On disk too, in the session's own folder (restarted.ts), so the host being away does not read as "no guards" once memory has none. Written when they change. */
    const file = this.keptGuardsFile(token)
    if (file && JSON.stringify(before?.guards ?? null) !== JSON.stringify(guards)) writeKeptGuards(file, guards)
  }

  /** The guards kept for a token's session: this process's, else those kept on disk (old, `at: 0`: the host is asked first). */
  private keptGuards(token: string): { at: number; guards: PlacedGuard[] } | null {
    const file = this.guardsKept.has(token) ? null : this.keptGuardsFile(token)
    return this.guardsKept.get(token) ?? (file ? readKeptGuards(file) : null)
  }

  /** Where a session's guards are kept on disk: `guards.json` beside its told.json, in its own folder while it runs; none without one. */
  private keptGuardsFile(token: string): string | null {
    const kit = PLACE_TOKEN.test(token) ? this.kitOf(token) : null
    return kit ? join(kit, 'kehikot', 'guards.json') : null
  }

  /**
   * The plugin's `tool.execute.before` for a guarded tool (`POST /api/guard`, see `guard` in
   * context.ts): what becomes of one call, the session's or a subagent's, under the guards of the
   * modules placed on its kehikko. Null: run it as written.
   */
  async guard(session: string, token: string | null, call: unknown, direct: boolean): Promise<GuardAnswer | null | 'unknown'> {
    return guard(
      { session, token, call, direct },
      {
        program: this.program,
        startedOf: (one) => this.startedOf(one),
        host: (asked) => (this.options.place ?? hostPlace)(asked),
        keptGuards: (one) => this.keptGuards(one),
        keepGuards: (one, guards) => this.keepGuards(one, guards),
      },
    )
  }

  /** Where what the conversation behind a token was last told is kept: beside its kit while it runs. */
  toldFileOf(token: string): string {
    return join(this.kitOf(token) ?? join(this.options.configBase ?? tmpdir(), 'kehikot-opencode-told'), 'kehikot', 'told.json')
  }

  /** What the conversation behind a token was last told (context.ts), in words; null when nothing is kept. */
  toldOf(token: string): Said | null {
    if (!PLACE_TOKEN.test(token)) return null
    return toldWords(this.toldFileOf(token))
  }

  /**
   * What a conversation of this project was last told, for the page's "What this conversation was
   * told": by the token of the run holding it, else the token the record gave it. Null when it was
   * told nothing this module kept (started elsewhere, or its session's kit is gone).
   */
  toldFor(projectPath: string | null, session: string): Said | null {
    if (!this.program.isId(session)) return null
    const run = [...this.runs.values()].find((one) => one.what === 'session' && !one.ended && (one.settled ?? one.id) === session && one.token)
    if (run?.token) return this.toldOf(run.token)
    const root = projectRoot(projectPath)
    const read = root.ok ? readPlaces(root.value) : null
    const token = read?.ok && Object.hasOwn(read.value.sessions, session) ? read.value.sessions[session]?.token : undefined
    return token ? this.toldOf(token) : null
  }

  /**
   * The place a token's conversation belongs to, as the record says — what a
   * Kehikot door is told (`/api/kehikot/place`). A conversation running here
   * that the program has not recorded yet belongs to the place it was started
   * at. Null for a token nothing here gave out.
   */
  placeOf(token: string, projectPath: string | null): RecordedPlace | null {
    const run = [...this.runs.values()].find((one) => one.token === token && !one.ended)
    const root = projectRoot(run?.projectPath ?? projectPath)
    const read = root.ok ? readPlaces(root.value) : null
    const recorded = read?.ok ? read.value : null
    const said = (conversation: string, key: string | null): RecordedPlace | null => {
      /* The kehikko off the record's entry, else the one the run was opened at (protocol 2.133.0 files by the space). */
      const read = key ? placeAt(recorded, key) : null
      const opened = run?.place ?? run?.at
      const place = read && read.kehikko === null && opened && placeKey(opened) === key ? { ...read, kehikko: opened.kehikko } : read
      if (!place) return null
      /* The step it was started for (protocol 2.124.0), as the record keeps it, or the task's run before the record has it. */
      const entry = recorded && Object.hasOwn(recorded.sessions, conversation) ? recorded.sessions[conversation] : undefined
      const step = entry?.step ?? (run && (run.settled ?? run.id) === conversation ? run.step : undefined)
      return { ...placeAnswer(conversation, place), ...(step ? { step } : {}) }
    }
    if (run) {
      const conversation = run.settled ?? run.id
      const home = recorded && run.settled ? homeOf(recorded, run.settled) : null
      /* Disconnected by a person: it belongs nowhere, whatever place its run was opened at. */
      if (!home && recorded && run.settled && isDetached(recorded, run.settled)) return null
      return said(conversation, home ?? (run.place ? placeKey(run.place) : run.settled ? null : run.key))
    }
    const found = recorded ? byToken(recorded, token) : null
    return found ? said(found.id, found.home) : null
  }

  /**
   * What the host is answered about a token (`/api/kehikot/place`, the protocol's `recordedPlaceResult`):
   * its place, with what is known of the conversation beside it when `facts` are asked for (protocol
   * 2.114.0) — they cost a look at git. With no place, `closed` when this module held the conversation
   * and the person disconnected it, which ends the notices it posted; never for one asleep, put away,
   * stopped or restarting, nor for a token this module does not know.
   */
  async recordedPlace(token: string, projectPath: string | null, facts = false): Promise<RecordedPlaceResult> {
    const place = this.placeOf(token, projectPath)
    if (!place) return { ok: true, place: null, ...(this.closedFor(token, projectPath) ? { closed: true as const } : {}) }
    return { ok: true, place: facts ? { ...place, facts: await this.factsOf(token, place.conversation, projectPath) } : place }
  }

  /** Whether the conversation behind a token is in the record and the person took it off its place, with nobody having assigned it since. */
  private closedFor(token: string, projectPath: string | null): boolean {
    const run = [...this.runs.values()].find((one) => one.token === token && !one.ended)
    const root = projectRoot(run?.projectPath ?? projectPath)
    const read = root.ok ? readPlaces(root.value) : null
    if (!read?.ok) return false
    const id = run ? run.settled : (byToken(read.value, token)?.id ?? null)
    return id !== null && isDetached(read.value, id)
  }

  /**
   * What is known of a conversation beside its place (protocol 2.114.0, `sessionFactsSchema`). Absent is
   * "not said": one this module did not start, and sees no process of, may run in a terminal elsewhere,
   * so nothing is said of whether it runs. The work is what git says of the folder its process runs in.
   */
  private async factsOf(token: string, conversation: string, projectPath: string | null): Promise<SessionFacts> {
    const run = [...this.runs.values()].find((one) => one.what === 'session' && one.token === token && !one.ended)
    const board = readTold(this.toldFileOf(token))?.board
    const warned = board?.warned.length ? { warned: board.warned } : {}
    if (!run) {
      const elsewhere = this.unviewed.get(conversation)
      if (elsewhere) return { running: true, ...(elsewhere.state === null ? {} : { working: elsewhere.state !== 'finished' }), ...warned }
      const read = projectPath ? readPlaces(projectPath) : null
      const entry = read?.ok && Object.hasOwn(read.value.sessions, conversation) ? read.value.sessions[conversation] : undefined
      const outside = !this.issued.has(token) && (placedKeys.has(token) || Boolean(entry?.seen))
      return { ...(outside ? {} : { running: false }), ...warned }
    }
    const state = this.standing(run).state
    const working = state === 'busy' || state === 'asks' ? { working: true } : state === 'idle' || state === 'typing' ? { working: false } : {}
    /* A project renamed while it runs: the process goes on in the folder under its new name. */
    const folder = run.cwd && existsSync(run.cwd) ? run.cwd : run.projectPath
    const work = await workFactsOf(folder, { project: run.projectPath }).catch(() => null)
    return { running: true, ...working, ...(work ? { work: [work] } : {}), ...warned }
  }

  /**
   * Which doors a running session would be given now that it was not, and
   * which it has that its kehikko no longer holds — by name, for the line that
   * offers a restart. Null when it was given none, or the host does not answer.
   */
  async doorsChanged(id: string): Promise<{ added: string[]; removed: string[] } | null> {
    const run = this.find(id)
    if (!run?.token) return null
    const kehikko = run.at?.kehikko && 'key' in run.at.kehikko ? run.at.kehikko.key : null
    const now = await (this.options.doors ?? hostDoors)({ projectPath: run.projectPath, projectId: run.projectId, token: run.token, kehikko }).catch(() => null)
    if (!now) return null
    const had = new Set(run.doors.map((door) => door.name))
    /* As a session would be given them now: with this module's own (`start`). */
    const has = new Set((withOwnDoor(now, this.host(), run.token) ?? now).map((door) => door.name))
    return { added: [...has].filter((name) => !had.has(name)), removed: [...had].filter((name) => !has.has(name)) }
  }

  /**
   * End a session whose project's folder was renamed under it, so that it is resumed in the new
   * folder: only on a person's press, and never while it is working. Its viewers are closed with
   * `CLOSED.moved` and open it again, which resumes the same session with the new folder as its
   * working directory. A sentence when it is not done.
   */
  restartIn(id: string, why: 'moved' | 'doors' = 'moved'): true | string {
    const run = this.find(id)
    if (!run) return 'That session is not running.'
    if (why === 'moved' && run.cwd === runHome(run)) return 'That session already runs in its project’s folder.'
    if (run.state === 'working') return 'It is working. Restart it when it is idle.'
    run.restarting = true
    this.log(`opencode: ${run.settled ?? run.id} is ended by a person to be resumed ${why === 'doors' ? 'with the doors of its kehikko now' : `in ${run.projectPath}`}`)
    kill(run.pty)
    return true
  }

  /**
   * What the program says is running, asked now. Not asked of a copy that
   * cannot answer, and that is said as what it is.
   */
  async running(file: string | null = this.program.find().file): Promise<Running> {
    if (!file) return { known: false, why: 'failed' }
    if (!(await this.program.supports(file)).lists) return { known: false, why: 'too-old' }
    return this.program.active(file).catch((): Running => ({ known: false, why: 'failed' }))
  }

  /**
   * Of what is running, the processes that hold this session and are not
   * this module's own: the background one if there is one — a view of it
   * starts nothing, so it is always the one to take — and otherwise a process
   * with a terminal of its own.
   */
  others(running: Running, session: string): { background: Active | null; open: Active | null } {
    if (!running.known) return { background: null, open: null }
    const mine = new Set([...this.runs.values()].map((run) => run.pty.pid))
    const there = running.active.filter((one) => one.session === session && !(one.pid !== null && mine.has(one.pid)))
    return { background: there.find((one) => one.kind === 'background' && one.handle) ?? null, open: there.find((one) => !(one.kind === 'background' && one.handle)) ?? null }
  }

  /**
   * Where the conversation recorded as `id` is now: `id` itself, or the
   * session OpenCode carried it on in (see `headOf`) — preferring one a
   * process is holding right now.
   */
  async head(projectPath: string, id: string, running?: Running): Promise<string> {
    const held = new Map((await this.program.sessions(projectPath, [id])).map((one) => [one.id, one]))
    const live = new Set<string>(running?.known ? running.active.map((one) => one.session) : [])
    for (const run of this.runs.values()) if (run.settled) live.add(run.settled)
    return headOf(id, held, live)
  }

  /**
   * Which conversation this run's process is showing now, and if it is no
   * longer the one recorded, make it the one recorded — as this place's
   * current session — and tell the viewers.
   *
   * It moves without this module doing anything: OpenCode resumes a
   * conversation under a new id, and a person may `/resume` another one or
   * `/clear` inside the terminal. Asked of the program itself
   * (its processes by `--session` in `ps`, `active` in program.ts: each process with the session it holds, by
   * pid); a copy that cannot be asked is followed by its record instead —
   * the conversation carried on from the recorded one that nobody else holds.
   *
   * Never for a view of a background session: that process is not this
   * module's, and it is `attach`ed to by its handle.
   */
  async track(run: Run): Promise<void> {
    if (run.what !== 'session' || run.ended || run.joined || !run.settled) return
    run.trackedAt = this.now()
    const running = await this.running()
    let now: string | null = null
    if (running.known) {
      const mine = running.active.find((one) => one.pid !== null && one.pid === run.pty.pid)
      if (mine && this.program.isId(mine.session)) now = mine.session
    }
    if (!now) {
      const head = await this.head(run.projectPath, run.settled, running)
      const { background, open } = this.others(running, head)
      if (head !== run.settled && !background && !open) now = head
    }
    if (!now || now === run.settled || run.ended) return
    await this.moveTo(run, now, running)
  }

  /**
   * The process behind a run is on another conversation now — `/resume` or `/clear` typed in it, or
   * the conversation carried on under a new id — once OpenCode has a record of it: the run
   * follows, and so does the record. Carried on, the old id is the same conversation a step behind
   * and is replaced wherever it is; switched (a `/clear`, a `/resume` of another), the new one is
   * listed at the place and is what opens there next, and the old one stays listed. Asked from
   * three sides — the run's process (`track`), its background job (`movedOn`) and its own
   * `SessionStart` hook (`context`) — and done once.
   */
  private async moveTo(run: Run, now: string, running?: Running): Promise<void> {
    if (run.ended || now === run.settled || !this.program.isId(now)) return
    if (!(await this.program.settled(run.projectPath, now, 0))) return
    if (run.ended || now === run.settled) return
    const was = run.settled ?? run.id
    const continued = (await this.head(run.projectPath, was, running)) === now
    if (run.ended || now === run.settled) return
    /* Switched: the question is the conversation's it left, whose record keeps it. */
    if (run.settled && !continued) run.decision = null
    run.settled = now
    if (run.joined) run.joined = { ...run.joined, session: now }
    this.log(`opencode: the process behind ${run.id} is now on ${now} (${continued ? 'carried on from' : 'switched from'} ${was}) — recorded as its place's session`)
    const known = (await this.program.sessions(run.projectPath, [now])).find((one) => one.id === now)
    /* A new conversation is called what it is called, which may be nothing yet: never the old one's name. */
    run.label = known?.label || (continued ? run.label : '')
    /* Carried on: the old id is the same conversation a step behind, and is replaced wherever it is. */
    if (continued) {
      const moved = follow(run.projectPath, was, now, { label: known?.label, lastActive: known?.lastActive })
      if (!moved.ok) this.log(`opencode: ${moved.error}`)
    }
    /* Disconnected by a person: the conversation goes on disconnected under its new id, never listed again at `run.at`. */
    const kept = stayDetached(run.projectPath, was, now)
    if (run.at && !(kept.ok && isDetached(kept.value, now))) {
      const written = attach(run.projectPath, run.at, now, { label: known?.label, lastActive: known?.lastActive })
      if (!written.ok) this.log(`opencode: ${written.error}`)
    }
    /* Switched: the token is the process's, and goes with it to the conversation it is on now (`passToken`). */
    if (!continued) {
      const passed = passToken(run.projectPath, was, now)
      if (!passed.ok) this.log(`opencode: ${passed.error}`)
    }
    for (const viewer of run.viewers) viewer.say({ exists: true, session: now, label: run.label })
    this.changed()
    void this.meter(run)
  }

  private async start(projectPath: string, id: string, asked: Extract<Opening, { what: 'session' }>): Promise<Run | Refusal> {
    const found = this.program.find()
    if (!found.file) return { code: CLOSED.missing, why: `${this.program.name} is not installed.` }
    /* The look at what a restart cut off goes first: it may be this very conversation. */
    await this.recovered(projectPath)

    const settled = await this.program.settled(projectPath, id, 0)
    if (asked.session && !settled) {
      return { code: CLOSED.refused, why: `${this.program.name} has no session by that id on this computer.` }
    }

    /* A session that exists may be open in a process this module did not start. Asked now, every
       time, and never remembered: see "A conversation that is already open somewhere else". */
    let copyOf: Active | null = null
    let unchecked: Run['unchecked'] = null
    if (settled) {
      const running = await this.running(found.file)
      if (!running.known) unchecked = running.why
      const { open } = this.others(running, settled)
      if (open && asked.copy) copyOf = open
      else if (open) {
        this.log(`opencode: ${settled} is open in another ${this.program.name} process (pid ${open.pid ?? '?'}) — nothing was started, and the page asks`)
        return { code: CLOSED.elsewhere, why: 'open in another process; nothing was started', elsewhere: elsewhereOf(open) }
      }
    }

    /* Where it runs (protocol 2.117.0, the kit's `serve/folder`): a new one in the folder it was sent, a recorded one in
       the folder it was started in, checked again — or nothing runs at all, and the person is told why. */
    const where = settled ? resumeFolder(projectPath, this.folderFor(projectPath, settled), checkFolder(projectPath)) : startFolder(projectPath, asked.folder, checkFolder(projectPath))
    if (!where.ok) {
      this.log(`opencode: ${settled ?? 'a new conversation'} was not run — ${where.why}`)
      return { code: CLOSED.refused, why: where.why }
    }

    const able = await this.program.supports(found.file)
    /* Protocol 2.126.0: a conversation that only reads is held to it on every start and resume, or not run at all. */
    const prepare = asked.prepare === true || readsOnly(projectPath, settled) || (!!settled && this.readOnlyIds.has(settled))
    if (prepare && (!able.reads || !this.program.readOnly)) return { code: CLOSED.failed, why: `This ${this.program.name} cannot be held to reading (it reads no session folder, or has no --agent), so the conversation that only reads was not run. Update ${this.program.name}.` }
    /* Asked to report only when this copy loads a plugin from a per-run folder and there is
       somewhere to report to. Otherwise the session has no state, and everything else is as it was. */
    const port = this.port()
    const tells = port !== null && able.tells
    const secret = tells ? randomBytes(24).toString('hex') : null
    /* The conversation's place, on every Kehikot door it is given (see `doorConfig.ts`). A copy
       that cannot take a per-run folder — or no host answering — starts with the person's own config. */
    const projectId = asked.projectId ?? projectIdAt(projectPath)
    let token: string | null = null
    let doors: SessionDoor[] = []
    let present: string[] = []
    let everywhere: HostPlace['everywhere'] = null
    let kehikkoSkills: HostPlace['kehikkoSkills'] = null
    if (able.configures) {
      token = (settled ? tokenFor(projectPath, settled, freshToken) : null) ?? freshToken()
      this.issue(token, { projectPath, projectId, place: asked.place })
      const kehikko = asked.place.kehikko && 'key' in asked.place.kehikko ? asked.place.kehikko.key : null
      /* The doors and, beside them, the modules on the kehikko — the latter for the skills' needs:
         a module with no MCP door is on the kehikko all the same. */
      const door = { projectPath, projectId, token, kehikko }
      const said = this.options.doors ? null : await (this.options.place ?? hostPlace)(door).catch(() => null)
      /* This module's own door is always among them, with the token (`withOwnDoor`, Jalez/kehikko-claude#80). */
      const got = withOwnDoor(said?.doors ?? (await (this.options.doors ?? hostDoors)(door).then((doors) => doors && onStartingHost(doors, this.host(), door.token)).catch(() => null)), this.host(), token)
      if (said?.modules) present = said.modules.map((one) => one.module)
      everywhere = said?.everywhere ?? null
      /* The skills the person wrote for this kehikko (protocol 2.53.0), in the same answer: written into its folder. */
      kehikkoSkills = said?.kehikkoSkills ?? null
      if (got?.length) doors = got
      else this.log('opencode: no host gave this session its doors; it starts with the agent’s own configuration')
    }
    const settings = readSettings(projectPath)
    /* A conversation Kehikot started for a space: its plugin answers its edit questions (never a shell
       command) when the person's "Permission mode for runs that spaces start" says so, at every start and resume. Never one the person opened, and never one that
       only reads (`prepare` wins). */
    const spaceRun = !prepare && (asked.task === true || startedForSpace(projectPath, settled) || (!!settled && this.taskIds.has(settled))) ? this.spaceRunOf(settings.spaceRunMode, able) : null
    /* Its folder (`OPENCODE_CONFIG_DIR`): the doors, the plugin, the skills the person wrote for the
       kehikko and those of every module on it, for this one process, removed with it (skills.ts). */
    const kit = able.configures ? await sessionKit(doors, { base: this.options.configBase, fetch: this.options.fetch, log: this.log, token, present, everywhere, kehikkoSkills, settings: { ...settings, folders: extraFolders(settings.folders, projectPath) }, tools: Boolean(able.tools), readOnly: prepare, spaceRun, unguarded: unguardedHook(await this.workQueue.fresh()) }).catch((error: unknown) => {
      this.log(`opencode: the session's folder could not be written — ${error instanceof Error ? error.message : String(error)}`)
      return null
    }) : null
    /* The one sentence this module sends a conversation, once, to one a restart cut off mid-turn
       (`recover`), when the person's setting says so. Sent by the session's plugin once it is up:
       OpenCode's TUI takes no prompt beside `--session`. */
    let line: string | undefined
    if (settled) {
      const read = readPlaces(projectPath)
      const entry = read.ok && Object.hasOwn(read.value.sessions, settled) ? read.value.sessions[settled] : undefined
      if (entry?.resumeLine && settings.resumeCutOff && kit && tells) line = resumeLine(restartOf())
      /* Opened: the person is looking at it, so the Inbox line about its cut-off turn has done its work. */
      if (entry?.resumeLine || entry?.cutOff?.open.some((one) => one.kind === 'turn')) {
        markSession(projectPath, settled, (one) => {
          if (line) one.resumed = { at: new Date(this.now()).toISOString(), told: true }
          delete one.resumeLine
          if (one.cutOff) one.cutOff = { ...one.cutOff, open: one.cutOff.open.filter((cut) => cut.kind !== 'turn') }
          return true
        })
      }
    }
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
    let pty: Pty
    let screen: Screen
    try {
      screen = await this.options.screen(asked.cols, asked.rows)
      pty = await this.options.spawn(found.file, args, {
        cwd: where.cwd,
        cols: asked.cols,
        rows: asked.rows,
        env: {
          ...this.program.environment(),
          /* Git kept in the folder it runs in (`serve/folder`): nothing for one in the project. */
          ...where.env,
          TERM,
          /* Everything this session is given for its one process: OpenCode reads this folder after
             the person's own configuration, and nothing of theirs is written. */
          ...(kit ? { OPENCODE_CONFIG_DIR: kit.dir } : {}),
          /* The secret travels here and nowhere else: not in `args`, which any process on the
             machine can list, and not in a file. */
          ...(secret ? { [TELL_ENV.port]: String(port), [TELL_ENV.secret]: secret, [TELL_ENV.session]: id } : {}),
          ...(able.tools && kit ? { KEHIKOT_OPENCODE_TOOLS: '1' } : {}),
          ...(line && settled ? { [SAY_ENV.line]: line, [SAY_ENV.to]: settled } : {}),
          ...(secret && settled ? { [OPENED_ENV]: settled } : {}),
        },
      })
    } catch (error) {
      removeKit(kit?.dir ?? null)
      const why = error instanceof Error ? error.message : String(error)
      this.log(`opencode: could not start ${found.file} in ${projectPath} — ${why}`)
      return { code: CLOSED.failed, why: `${this.program.name} could not be started on this machine.` }
    }

    const run: Run = {
      what: 'session',
      id,
      settled,
      projectPath,
      cwd: where.cwd,
      folder: where.folder,
      projectId,
      restarting: false,
      place: asked.place,
      at: asked.place,
      key: placeKey(asked.place),
      label: '',
      asked: 0,
      touched: false,
      stirredAt: this.now(),
      printedAt: this.now(),
      attendedAt: this.now(),
      typedAt: 0,
      state: null,
      told: null,
      turnEnd: null,
      decision: null,
      reminder: turnReminder(),
      agents: new Map(),
      found: [],
      stateSince: this.now(),
      turned: false,
      seen: false,
      secret,
      notices: { left: NOTICES_AT_ONCE, at: this.now() },
      background: 0,
      joined: null,
      copyOf,
      unchecked,
      rested: false,
      trackedAt: this.now(),
      idle: null,
      startedAt: this.now(),
      pty,
      screen,
      viewers: new Set(),
      joining: new Map(),
      looking: new Set(),
      ended: false,
      token,
      doors,
      config: null,
      plugin: kit?.dir ?? null,
      owned: false,
      kept: null,
      status: null,
      statusAt: this.now(),
      statusTaken: 0,
      idleAt: 0,
      prompt: emptyPrompt(),
      ...(asked.prompt && !settled ? { briefed: true as const } : {}),
      ...(prepare ? { prepare: true as const } : {}),
    }
    this.runs.set(id, run)
    /* Had a turn before a restart (the kit's restart state): a question from it is a real one. */
    if (run.settled) {
      const recorded = readPlaces(projectPath)
      if (recorded.ok && Object.hasOwn(recorded.value.sessions, run.settled) && recorded.value.sessions[run.settled]!.turned) run.turned = true
    }
    this.keepWatching()
    this.log(`opencode: ${found.file} ${settled ? `resume ${settled}` : '(new)'}${tells ? ', asked to report' : ''}${doors.length ? `, ${doors.length} door${doors.length === 1 ? '' : 's'}` : ''}${kit?.skills.length ? `, ${kit.skills.length} skill${kit.skills.length === 1 ? '' : 's'}` : ''}${line ? ', told it was cut off' : ''} in ${projectPath} (pid ${pty.pid})`)
    if (copyOf) this.log(`opencode: ${settled} is open in another process (pid ${copyOf.pid ?? '?'}) and a person chose to open it here anyway`)
    if (unchecked) {
      this.log(`opencode: ${settled} was resumed without asking whether it is open elsewhere — ${unchecked === 'too-old' ? 'this copy cannot be asked' : 'the asking failed'}`)
      run.screen.write(uncheckedLine(this.program.name, unchecked))
    }
    this.recount(projectPath)
    if (settled) this.remember(run, asked.place)
    this.follow(run)
    return run
  }

  /**
   * Record that this run's session belongs to a place — if the session exists.
   * One that does not yet is recorded by `settle` when it does.
   */
  private remember(run: Run, place: NamedPlace): void {
    run.at = place
    this.changed()
    if (!run.settled) return
    /* Opened here: listed here, and the last opened here. It does not become this place's — that
       is a person's say ("Make this the kehikko's own") — unless it belonged nowhere, when a person
       picking it at this place is the say. */
    const read = readPlaces(run.projectPath)
    /* Disconnected by a person: opening it again is not their say. It stays off every place until
       somebody assigns it (Connect, /kehikot-here). */
    const detached = read.ok && isDetached(read.value, run.settled)
    const homeless = read.ok && !homeOf(read.value, run.settled)
    const written = detached
      ? read
      : homeless
        ? assign(run.projectPath, place, run.settled, { label: run.label, lastActive: this.now() })
        : attach(run.projectPath, place, run.settled, { label: run.label, lastActive: this.now() })
    if (!written.ok) this.log(`opencode: ${written.error}`)
  }

  private follow(run: Run): void {
    let asked = 0
    run.pty.onData((chunk) => {
      run.stirredAt = this.now()
      run.printedAt = run.stirredAt
      run.screen.write(chunk)
      if (run.what === 'install') {
        const kept = this.installs.get(run)
        if (kept) kept.output = (kept.output + chunk).slice(-INSTALL_LOG)
      }
      for (const viewer of run.viewers) viewer.output(chunk)
      for (const since of run.joining.values()) since.push(chunk)
      /* A new session exists once the program has written its record, which
         is when the person first says something. Asked when the program
         speaks rather than on a clock, and not more often than this. */
      if (run.what === 'session' && (!run.settled || (!run.label && run.asked < LABEL_TRIES)) && this.now() - asked >= SETTLE_EVERY) {
        asked = this.now()
        void this.settle(run)
      } else if (run.what === 'session' && run.settled && this.now() - run.trackedAt >= TRACK_EVERY) {
        /* Which conversation is on screen is asked while the program speaks, and not more often than this. */
        void this.track(run).catch(() => {})
      }
    })
    run.pty.onExit(({ exitCode }) => {
      run.ended = true
      removeKit(run.plugin)
      if (run.idle) clearTimeout(run.idle)
      this.runs.delete(run.id)
      /* Gone: no state to show for it, and nothing held about it is still true. */
      if (run.what === 'session') {
        void this.recorder?.forget(run.settled ?? run.id)
        run.state = null
        this.tell(run)
      }
      void this.finish(run, exitCode)
    })
  }

  /** Ask the program whether this session exists yet, and what it is called; record what it says. */
  async settle(run: Run): Promise<void> {
    if (run.what !== 'session') return
    if (!run.settled) {
      run.settled = await this.program.settled(run.projectPath, run.id, run.startedAt)
      if (!run.settled) return
      if (run.prepare) this.readOnlyIds.add(run.settled)
      for (const viewer of run.viewers) viewer.say({ exists: true, session: run.settled })
    }
    run.asked += 1
    if (run.title) this.entitle(run.settled, run.title)
    delete run.title
    const known = (await this.program.sessions(run.projectPath, [run.settled])).find((one) => one.id === run.settled)
    const label = this.titled(run.settled, known)
    if (run.place) {
      /* Started here: it belongs here from its first moment, with its token. */
      if (this.taskIds.has(run.id)) this.taskIds.add(run.settled)
      const written = born(run.projectPath, run.place, run.settled, run.token, { label, lastActive: known?.lastActive, ...(run.step ? { step: run.step } : {}), ...(run.prepare ? { prepare: true } : {}), ...(this.taskIds.has(run.id) ? { task: true } : {}), folder: run.folder ?? null })
      if (!written.ok) this.log(`opencode: ${written.error}`)
      run.place = null
      if (run.state) this.markWorking(run.projectPath, run.settled, run.state, !run.joined)
    } else {
      note(run.projectPath, run.settled, { label, lastActive: known?.lastActive })
    }
    /* Asked before the record held it. */
    if (run.decision) this.keepDecision(run.projectPath, run.settled, run.decision)
    if (label && label !== run.label) {
      run.label = label
      for (const viewer of run.viewers) viewer.say({ label, session: run.settled })
      this.changed()
    }
  }

  private async finish(run: Run, exitCode: number): Promise<void> {
    let code: number = run.restarting ? CLOSED.moved : run.rested ? CLOSED.rested : CLOSED.ended
    let why = run.restarting ? 'restarting in the new folder' : run.rested ? 'put away while it was quiet' : `the session ended (${exitCode})`
    if (run.what === 'install') {
      const found = this.program.find()
      const done = exitCode === 0 && found.file !== null
      code = done ? CLOSED.installed : CLOSED.notInstalled
      const kept = this.installs.get(run)
      why = done ? `installed at ${found.file}` : this.program.explain(kept?.output ?? '', exitCode, kept?.line ?? '')
      this.log(`opencode: the installer exited with ${exitCode}; ${found.file ?? 'no binary found'}`)
    } else {
      await this.settle(run).catch(() => {})
      this.log(`opencode: session ${run.settled ?? run.id} ended (${exitCode})`)
    }
    for (const viewer of [...run.viewers, ...run.joining.keys()]) viewer.close(code, why)
    run.viewers.clear()
    run.joining.clear()
    run.looking.clear()
    run.screen.dispose()
  }

  /**
   * Put a viewer on a run: the screen as it stands, then everything after.
   *
   * The screen is asked for from inside the emulator's own write queue, so
   * what is sent is everything the pty said up to this moment. What the pty
   * says between this call and the screen being taken is not in it — it is
   * queued behind the marker — so it is kept for this viewer (`joining`) and
   * sent right behind the screen, and only then does the viewer follow along:
   * nothing twice and nothing missed. A viewer that leaves before its screen
   * is taken is sent nothing and is never added. Then the pty is
   * told this viewer's size, which is also what makes a full-screen program
   * redraw itself for the window it is now in.
   */
  attach(run: Run, viewer: Viewer, cols: number, rows: number, how: 'new' | 'resumed' | 'attached' | 'background' | 'copy' | 'install', watched = true): void {
    if (run.idle) clearTimeout(run.idle)
    run.idle = null
    viewer.say({
      opened: how,
      session: run.what === 'session' ? (run.settled ?? run.id) : null,
      label: run.label,
      exists: Boolean(run.settled),
      state: run.state,
      since: run.stateSince,
      /* What this run is, for as long as it is on screen: a view of a session
         running in the background, a copy beside another process, or one
         resumed without the program having been asked. */
      ...(run.joined && !run.owned ? { background: elsewhereOf(run.joined) } : {}),
      ...(run.copyOf ? { copyOf: elsewhereOf(run.copyOf) } : {}),
      ...(run.unchecked ? { unchecked: run.unchecked } : {}),
      /* The project's folder was renamed while it ran: the program still has the old one. */
      ...(run.what === 'session' && movedWord(run).moved ? movedWord(run) : {}),
    })
    /* On screen until the page says otherwise: a view connects when it is shown, unless its
       opening said it is not (behind another view, or on a page the host keeps hidden). */
    if (watched) {
      run.looking.add(viewer)
      this.opened(run)
      if (run.what === 'session') {
        this.toldResumed(run)
        this.saw(run)
      }
    }
    /* The same viewer attaching again replaces its own wait rather than adding a second. */
    run.viewers.delete(viewer)
    const since: string[] = []
    run.joining.set(viewer, since)
    run.screen.write('', () => {
      if (run.joining.get(viewer) !== since) return
      run.joining.delete(viewer)
      if (run.ended) return
      const screen = run.screen.serialize()
      if (screen) viewer.output(screen)
      for (const chunk of since) viewer.output(chunk)
      run.viewers.add(viewer)
      this.resize(run, cols, rows)
      void this.meter(run, viewer)
    })
  }

  /**
   * The page says whether this viewer has the run on screen. A view mounted
   * behind another keeps following, and is not somebody looking.
   */
  look(run: Run, viewer: Viewer, looking: boolean): void {
    if (run.ended) return
    if (looking) {
      run.looking.add(viewer)
      this.opened(run)
      this.toldResumed(run)
      this.saw(run)
      return
    }
    if (run.looking.delete(viewer) && run.looking.size === 0) this.left(run)
  }

  /**
   * A person opened the session: its subagents' finished research is in front of them, and those
   * items go — the rule every finished item of the session follows.
   */
  private opened(run: Run): void {
    if (!run.found.length) return
    run.found = []
    this.changed()
  }


  /** How the turns of conversations this module does not run ended (`tellAdopted`), by session: an Inbox line each. */
  private readonly toldAdopted = new Map<string, ActivityRow>()

  /**
   * `tell_finished` from a conversation placed with this module after it started (protocol 2.99.0): it
   * has no token on its door's URL, so it gives its key (`placeToken`), and no run here holds it. Its
   * record is found by the key, and how its turn ended is its own Inbox line, as a run's would be.
   * Null for a key no record of a known project holds.
   */
  tellAdopted(token: string, kind: string, label: string): string | null {
    if (!PLACE_TOKEN.test(token) || !(TURN_KINDS as readonly string[]).includes(kind)) return null
    const projects = [...new Set([...(placedKeys.has(token) ? [placedKeys.get(token)!] : []), ...this.projects])]
    for (const projectPath of projects) {
      const read = readPlaces(projectPath)
      const hit = read.ok ? byToken(read.value, token) : null
      if (!read.ok || !hit) continue
      const words = label.replace(/\s+/g, ' ').trim().slice(0, kind === 'needs-decision' ? 1000 : 120)
      const told = { kind: kind as TurnKind, label: words }
      const end = turnEnd({ told, waking: 0 })
      const at = hit.home ? placeAt(read.value, hit.home) : null
      const place: NonNullable<ActivityRow['place']> = activityPlace(at) ?? {}
      const entry = read.value.sessions[hit.id]
      const question = turnQuestion(end, { module: ID, session: hit.id })
      /* A decision is its own item (`:decision`), kept in the record through the turns that follow until the
         person answers (`keepDecision`) or the agent asks a newer one; how a later turn ended is the other. */
      this.toldAdopted.delete(hit.id)
      if (end.event === DECISION_EVENT) {
        const asked = { ...end, at: this.now() }
        this.keepDecision(projectPath, hit.id, asked)
        return decisionReply(words, this.decisionStands(projectPath, hit.id, asked.at), this.answerWay(token, projectPath, hit.id))
      }
      const row: ActivityRow = {
        id: hit.id,
        state: end.state,
        label: clip((end.label ?? '').replace(/\s+/g, ' ').trim() || saidName({ label: entry?.label ?? '', projectPath, id: hit.id, started: entry ? Date.parse(entry.added) : null }), ACTIVITY_LABEL),
        ...(Object.keys(place).length > 0 ? { place } : {}),
        since: this.now(),
        detail: clip(end.detail, ACTIVITY_DETAIL),
        ...(end.event ? { event: end.event } : {}),
        ...(question ? { question } : {}),
        session: hit.id,
        project: projectPath,
      }
      this.toldAdopted.set(hit.id, row)
      while (this.toldAdopted.size > 64) this.toldAdopted.delete(this.toldAdopted.keys().next().value!)
      this.changed()
      const listed = this.activity(projectPath)
      /* A line the conversation already has by its state stands instead of this one (`activityRows`). */
      const stands = !listed.includes(row) ? (listed.some((one) => one.id === hit.id) ? 'state' : 'nowhere') : this.shownIn(projectPath) ? 'now' : 'kept'
      return endReply(told.kind, stands)
    }
    return null
  }

  /**
   * The session's agent says what it finished (`tell_finished` at this module's door): `event` one
   * of the manifest's, `label` a few words. Believed only from the conversation's own place token,
   * which only its own doors carry — its agent and that agent's subagents. Waits for the turn to
   * end, or for a subagent that was running when it was said to. Null when the token is no running
   * session's.
   */
  tellFinished(token: string, kind: string, label: string): string | null {
    if (!PLACE_TOKEN.test(token) || !(TURN_KINDS as readonly string[]).includes(kind)) return null
    const run = [...this.runs.values()].find((one) => one.what === 'session' && !one.ended && one.token === token)
    if (!run) return null
    /* A decision's question is shown whole (protocol 2.55.0: up to the item's question limit, said by `readTellFinished`). */
    const words = label.replace(/\s+/g, ' ').trim().slice(0, kind === 'needs-decision' ? 1000 : 120)
    if (run.secret === null) return this.tellUnheard(run, token, kind as TurnKind, words)
    run.told = { event: kind, label: words || (kind === RESEARCH_COMPLETE_EVENT ? run.label || 'Research' : ''), at: this.now() }
    if (kind === RESEARCH_COMPLETE_EVENT && run.agents.size) return 'Noted. The person is told “Research complete” when this turn ends, or when the subagent saying this finishes.'
    const way = this.answerWay(token, run.projectPath, run.settled ?? run.id)
    return kind === DECISION_EVENT && way !== 'typed' ? decisionReply(run.told.label, 'turn-end', way) : toldReply({ kind: kind as TurnKind, label: run.told.label }, true)
  }

  /**
   * `tell_finished` in a session this module runs and whose turns' ends it does not hear (no `secret`:
   * a copy of the program that cannot report). There is no turn's end to wait for: a decision is its
   * Inbox item at once, kept as any other. Anything else is not kept: the Inbox shows the session by
   * its state.
   */
  private tellUnheard(run: Run, token: string, kind: TurnKind, words: string): string {
    const id = run.settled ?? run.id
    if (kind !== DECISION_EVENT) return endReply(kind, run.joined || this.activity(run.projectPath).some((row) => row.id === id) ? 'state' : 'nowhere')
    const end = turnEnd({ told: { kind, label: words }, waking: 0 })
    run.decision = { ...end, at: this.now() }
    if (run.settled) this.keepDecision(run.projectPath, run.settled, run.decision)
    else this.changed()
    return decisionReply(words, this.decisionStands(run.projectPath, id, run.decision.at), this.answerWay(token, run.projectPath, id))
  }

  /** Where a conversation's question, kept at `at`, stands with the person. */
  private decisionStands(projectPath: string, id: string, at: number): Standing {
    if (!this.activity(projectPath).some((row) => row.id === `${id}:decision` && row.since === at)) return 'nowhere'
    return this.shownIn(projectPath) ? 'now' : 'kept'
  }

  /** Whether a page in Kehikot passes this project's list on to the Inbox now. One that begins later is handed it as it stands (`subscribe`). */
  private shownIn(projectPath: string): boolean {
    return [...this.followers].some((one) => one.notices && one.activity !== undefined && (one.project ?? projectPath) === projectPath)
  }

  /** How an answer from the Inbox gets back to the conversation `token` is, by what delivery does with it (`deliverySessions`, `resumeFor`). */
  private answerWay(token: string, projectPath: string, id: string): AnswerWay {
    /* The host reads a session's messages by its place: none, and nothing is ever delivered. */
    if (!this.placeOf(token, projectPath)) return 'unreachable'
    const wake = readSettings(projectPath).wakeOnMessages
    const run = this.runOf(id)
    const here = run !== null && run.token !== null && (run.joined === null || run.owned)
    if (!here) return wake ? 'elsewhere' : 'elsewhere-waits'
    if (!wake) return 'waits'
    return run?.copyOf ? 'copy' : 'typed'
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
   * A person has it on screen: what it is waiting for is in front of them, and its Inbox line goes.
   * Kept in the record while it waits (`looked`), so that a restart does not bring the line back.
   * Written whether or not it was already seen in memory: this is the one path a look always takes.
   */
  private saw(run: Run): void {
    this.keepLooked(run)
    if (run.seen) return
    run.seen = true
    if (run.state === 'needs-you') this.changed()
  }

  /**
   * Write that a person had this needs-you conversation on screen (`looked`), once per question.
   * Every place `seen` becomes true for one waiting calls it: a seen held only in memory is lost to
   * a restart, the view ending, or a state flap, and the line comes back (`needsYou`).
   */
  private keepLooked(run: Run): void {
    if (run.state !== 'needs-you' || !run.settled) return
    const at = new Date(this.now()).toISOString()
    const written = markSession(run.projectPath, run.settled, (entry) => {
      if (entry.looked) return false
      entry.looked = at
      return true
    })
    if (!written.ok) this.log(`opencode: ${written.error}`)
  }

  /** Whether the record says a person had this conversation on screen while it was waiting for them (`saw`). */
  private lookedAt(projectPath: string, id: string | null): boolean {
    if (!id) return false
    const read = readPlaces(projectPath)
    return read.ok && Boolean(read.value.sessions[id]?.looked)
  }

  /** The last person looking at it looked away. */
  private left(run: Run): void {
    run.stirredAt = this.now()
    run.attendedAt = run.stirredAt
  }

  /**
   * The program in a session reported something (see "Told, not read").
   *
   * `session` is the id the pty was started on and `secret` what the report
   * carried. False for anything that is not a running session's own report;
   * the caller answers every such thing the same way, so that what is running
   * cannot be learned by asking.
   */
  heard(session: string, secret: string | null, event: string, thread: string | null = null, agent: { id: string; type: string | null; task?: string | null } | null = null, usage: Reported | null = null, waiting: Waiting | null = null): boolean {
    const run = this.runs.get(session)
    if (!run || run.what !== 'session' || run.ended || !run.secret || !sameTicket(secret, run.secret)) return false
    if (!WORDS.includes(event)) return true
    /* The tokens of an answer, or a compaction (meter.ts): nothing about the session's state. */
    if (event === 'Usage' || event === 'Compacted') {
      const id = thread && this.program.isId(thread) ? thread : run.settled
      if (!id) return true
      if (event === 'Usage' && usage) this.gauges.usage(id, usage, this.now())
      if (event === 'Compacted') this.gauges.compacted(id, this.now())
      if (run.settled === id) void this.meter(run)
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
      run.told = null
      run.reminder.prompt(this.now())
      if (run.turnEnd) {
        run.turnEnd = null
        this.changed()
      }
    }
    /* The turn ended: how, by THE RULE (protocol 2.55.0) — what its agent declared, or else a stall.
       OpenCode says nothing at a turn's end of anything set up to wake it (no count of background
       tasks or scheduled wake-ups), so `waking` is null; and it has no refusal of its own (a permission
       is asked of the person, `PermissionRequest`, and a `deny` rule is the person's). */
    if (event === 'Stop') {
      const told = run.told && (TURN_KINDS as readonly string[]).includes(run.told.event) ? { kind: run.told.event as TurnKind, label: run.told.label } : null
      run.turnEnd = turnEnd({ told, waking: null, folder: run.cwd || run.projectPath })
      if (run.turnEnd.event === DECISION_EVENT) {
        run.decision = { ...run.turnEnd, at: this.now() }
        if (run.settled) this.keepDecision(run.projectPath, run.settled, run.decision)
      }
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
      } else if (thread !== run.settled) void this.moveTo(run, thread).catch(() => {})
    }
    /* Where it is: every word OpenCode's bus or hooks made, and `Ready`, the plugin's word for a
       conversation at its prompt before any turn (OpenCode says nothing then: a session is idle by
       being absent from its status list). Said as it changed, so taken at once. */
    if (Object.hasOwn(WHERE, event) && (!thread || thread === run.settled || !run.settled)) this.where(run, WHERE[event]!, 0)
    /* An approval or its question tool on screen: what it waits for, in OpenCode's words (`waitingOf`). */
    if (event === 'PermissionRequest' || event === 'AskUser') run.waiting = waiting
    const state = this.program.signal(event)
    if (state) this.become(run, state)
    return true
  }

  /**
   * A session's state changed. Said to everything following, and — when it
   * came to need the person or finished while nobody had it on screen —
   * raised as a notice, once.
   *
   * "Once" is per change: a second report of the same state is not a change.
   * Nothing is raised about a session somebody is looking at — they saw it —
   * and a session that has spent its ration (`NOTICES_AT_ONCE`) waits.
   */
  /**
   * Since when a conversation has been in `state`: when it was first seen there, kept for as long
   * as it stays there. Its Inbox item's `since` is this, so the same state said again is the same
   * item and never news again — whichever of a view (a run) or the background sweep (`Unviewed`)
   * says it, and after this module restarts (the record's `stated`). Only a move to another state
   * starts a new `since`.
   */
  private entered(projectPath: string, id: string | null, state: State | null): number {
    const now = this.now()
    if (!id || state === null) return now
    const kept = this.stated.get(id)
    if (kept) {
      if (kept.state === state) return kept.since
    } else {
      /* Nothing in memory: this module started since. The record says what it last saw. */
      const read = readPlaces(projectPath)
      const recorded = read.ok ? read.value.sessions[id]?.stated : undefined
      if (recorded && recorded.state === state && recorded.since <= now) {
        this.stated.set(id, recorded)
        return recorded.since
      }
    }
    this.stated.set(id, { state, since: now })
    /* Bounded: the oldest is forgotten first, and its record still holds it. */
    if (this.stated.size > 4096) this.stated.delete(this.stated.keys().next().value!)
    const written = markSession(projectPath, id, (entry) => {
      if (entry.stated?.state === state && entry.stated.since === now) return false
      entry.stated = { state, since: now }
      return true
    })
    if (!written.ok) this.log(`opencode: ${written.error}`)
    return now
  }

  private become(run: Run, state: State | null): void {
    if (run.state === state) return
    /* The kit's one live state (`liveState`): a conversation with no turn yet is at an empty prompt and has asked
       nothing; working or finishing is a turn; seen is on screen now, or a question looked at before. Null is a run
       that stopped. */
    const live = state === null ? null : liveState(run.state, { said: state, turned: hadTurn(run), looking: run.looking.size > 0, looked: state === 'needs-you' && this.lookedAt(run.projectPath, run.settled) })
    if (state !== null && !live) {
      this.log(`opencode: ${run.settled ?? run.id} said it is waiting before its first turn — not taken as needing anyone`)
      return
    }
    run.state = state
    run.stateSince = this.entered(run.projectPath, run.settled ?? run.id, state)
    if (live) run.turned = live.turned
    run.seen = live ? live.seen : run.looking.size > 0
    /* What it waits for is the question's own: gone when it moves on (`waitingOf`). */
    if (state !== 'needs-you') run.waiting = null
    if (state === 'finished' && run.secret !== null) run.idleAt = Math.max(run.idleAt, run.stateSince)
    this.markWorking(run.projectPath, run.settled, state, !run.joined, run.background || 0)
    /* Seen because somebody has it on screen as it comes to wait: written, so that it stays seen. */
    if (run.looking.size > 0) this.keepLooked(run)
    this.tell(run)
    void this.meter(run)
    if (state !== 'needs-you' && state !== 'finished') return
    /* A turn that ended needing the person (protocol 2.55.0: a decision, a stall) is told in the words
       of how it ended, and drawn as needing them (`noticeLine`). */
    const end = state === 'finished' ? endOf(run) : null
    const asks = end?.state === 'attention' ? noticeAsks(end) : undefined
    if (run.looking.size > 0) return
    const ration = run.notices
    ration.left = Math.min(NOTICES_AT_ONCE, ration.left + (this.now() - ration.at) / NOTICE_EVERY)
    ration.at = this.now()
    if (ration.left < 1) return
    ration.left -= 1
    const at = run.at
    this.noticed += 1
    this.raise({
      seq: this.noticed,
      session: run.settled ?? run.id,
      state,
      label: saidName({ label: run.label, projectPath: run.projectPath, id: run.settled ?? run.id, started: run.startedAt }),
      projectPath: run.projectPath,
      epic: at?.epic ?? null,
      parts: (at?.parts ?? []).map((id, index) => at?.partNames?.[index] || id),
      kehikko: at?.kehikkoName ?? '',
      partIds: [...(at?.parts ?? [])],
      ...(at?.space ? { space: at.space } : {}),
      kehikkoKey: at?.kehikko && 'key' in at.kehikko ? at.kehikko.key : null,
      ...(asks ? { asks } : {}),
      at: this.now(),
    })
  }

  /** Say a session's state to its viewers and to every page following. */
  private tell(run: Run): void {
    const stated: Stated = { session: run.settled ?? run.id, state: run.state, since: run.stateSince }
    for (const viewer of run.viewers) viewer.say({ ...stated })
    for (const follower of this.followers) follower.state(stated)
    this.changed()
  }

  /** The activity list, whole, to every follower — but only when it differs from the last one. */
  /** The record changed under the lists (a person assigned a conversation): the activity lists are said again. */
  recorded(): void {
    this.changed()
  }

  private changed(): void {
    for (const follower of this.followers) {
      const rows = this.activity(follower.project ?? null)
      const text = JSON.stringify(rows)
      if (text === this.activityIs.get(follower)) continue
      this.activityIs.set(follower, text)
      follower.activity?.(rows)
    }
  }

  /** The activity list as it stands — one project's, or every project's (for a test, and for a page that has just arrived). */
  activity(project: string | null = null): ActivityRow[] {
    /* The sessions, and nothing about conversations that belong to no kehikko: that is said on the
       page of the kehikko that has none, not in the Inbox. A host closes an item absent from the list. */
    return activityRows(this.runs.values(), project, this.unviewed.values(), [...this.extras.values()].flat().concat([...this.toldAdopted.values()]))
      .filter((row) => !this.outlived(row))
      .slice(0, ACTIVITY_ITEMS)
  }

  /**
   * Whether an Inbox line asking the person to look at a conversation — it needs them, its turn or
   * its background work was cut off, or it was resumed after a restart — is one they have been in
   * since (`engagedAfter`): then it is withdrawn here, whichever process runs the conversation; the
   * host never closes it on its own. Going to work counts where the record is kept (`readCutOffs`).
   */
  private outlived(row: ActivityRow): boolean {
    /* A question: a key is not an answer, sending is. */
    const sent = row.id.endsWith(':decision')
    const session = row.id.startsWith('cut-off:') ? row.id.slice(8) : row.id.startsWith('resumed:') ? row.id.slice(8) : row.id.endsWith(':decision') ? row.id.slice(0, -9) : row.state === 'attention' && !row.id.includes(':') ? row.id : null
    return session !== null && this.engagedAfter(row.project, session, row.since, false, sent)
  }

  /**
   * Hand a notice to ONE page that can pass it on — the one that began
   * following last — or hold it for the next that arrives. One, because every
   * page of this module could say it and a person should be told once.
   */
  private raise(notice: Notice): void {
    const taker = [...this.followers].reverse().find((one) => one.notices)
    if (taker) return taker.notice(notice)
    this.held.push(notice)
    if (this.held.length > NOTICES_HELD) this.held.shift()
  }

  /**
   * Follow along: told every change of state from now on, and — a moment
   * later (`HELD_WAIT`) — handed the notices nobody was there for: those
   * that are still true then, which is to say the session is still in that
   * state and still on nobody's screen. Returns the function that stops
   * following.
   */
  subscribe(follower: Follower): () => void {
    this.followers.add(follower)
    const rows = this.activity(follower.project ?? null)
    this.activityIs.set(follower, JSON.stringify(rows))
    follower.activity?.(rows)
    for (const run of this.sessions()) {
      if (run.state) follower.state({ session: run.settled ?? run.id, state: run.state, since: run.stateSince })
    }
    for (const one of this.unviewed.values()) {
      if (one.state) follower.state({ session: one.session, state: one.state, since: one.since })
    }
    const hand = () => {
      if (!this.followers.has(follower)) return
      for (const notice of this.held.splice(0)) {
        const run = this.find(notice.session)
        if (run ? run.state === notice.state && run.looking.size === 0 && !run.seen : this.unviewed.get(notice.session)?.state === notice.state) follower.notice(notice)
      }
    }
    if (follower.notices && this.held.length) {
      if (this.heldWait > 0) setTimeout(hand, this.heldWait).unref?.()
      else hand()
    }
    /* The background sessions of the places were not asked about while nobody followed. */
    if (follower.project) this.know(follower.project)
    if (this.followers.size === 1) this.kick()
    else this.keepWatching()
    return () => {
      this.followers.delete(follower)
      this.activityIs.delete(follower)
    }
  }

  /**
   * Put away the sessions that are done and that nobody is looking at
   * (see `QUIET_REST`). Called on a clock; returns the ones it ended.
   *
   * What decides is what the session's program has said it is doing:
   *
   *  - `working`, `needs-you`: never. Not after an hour and not after a day.
   *    One is an agent mid-task; the other holds a question whose answer
   *    exists nowhere but in that process.
   *  - `finished`: once it has been finished, and left alone, for the whole
   *    time. Counted from the turn ending, the last thing a person typed, or
   *    the last person looking away, whichever is latest. What it prints at
   *    its prompt does not start the clock again.
   *  - nothing known — a copy too old to report, or one whose reports do not
   *    arrive: the rule there was before, silence for the whole time.
   *
   * Never one somebody has on screen, and never the installer. Nothing is
   * recorded and nothing is said to a person: a viewer still following from
   * behind another view is told `rested` and lets go, and the place resumes
   * the session when it is next opened.
   *
   * This is also where a `working` that has outlived its evidence is taken
   * back (see `STALE_WORK`).
   */
  rest(): Run[] {
    const put: Run[] = []
    for (const run of this.runs.values()) {
      if (run.what !== 'session' || run.ended || run.rested) continue
      /* Not a view of a background session: the program is asked what that one is doing (`watch`). */
      if (run.state === 'working' && !run.joined && this.now() - run.printedAt >= this.stale) {
        this.log(`opencode: ${run.settled ?? run.id} was working and has printed nothing for ${Math.round((this.now() - run.printedAt) / 60_000)} min — its state is no longer known`)
        this.become(run, null)
      }
      if (run.looking.size > 0 || run.state === 'working' || run.state === 'needs-you') continue
      /* A turn that ended with background work still running (a server, a watcher, a build) is not a
         session that is done: putting it away would kill that work. It goes on being kept until the
         program says otherwise — its next turn ends with the count — or a person ends it. */
      if (run.background > 0) continue
      /* A task's conversation that has not taken its brief is asking the person something first: ended, the brief goes with it. */
      if (run.briefed && !hadTurn(run)) continue
      const finished = run.state === 'finished'
      const quietFor = this.now() - (finished ? Math.max(run.stateSince, run.attendedAt) : run.stirredAt)
      if (quietFor < this.quiet) continue
      run.rested = true
      this.log(
        `opencode: put away ${run.settled ?? run.id}, which nobody was looking at and which had ${finished ? 'been finished' : 'printed nothing'} for ${Math.round(quietFor / 60_000)} min — its place resumes it`,
      )
      kill(run.pty)
      put.push(run)
    }
    return put
  }

  detach(run: Run, viewer: Viewer): void {
    run.viewers.delete(viewer)
    run.joining.delete(viewer)
    if (run.looking.delete(viewer) && run.looking.size === 0) this.left(run)
    /* Never one started with a task's brief: it holds that, whether or not it has been recorded yet. */
    if (run.what !== 'session' || run.ended || run.viewers.size + run.joining.size > 0 || run.touched || run.settled || run.briefed || run.idle) return
    run.idle = setTimeout(() => {
      run.idle = null
      if (run.ended || run.viewers.size + run.joining.size > 0 || run.touched) return
      /* Asked once more: the program may have recorded it since. */
      void this.settle(run)
        .catch(() => {})
        .then(() => {
          if (run.ended || run.viewers.size + run.joining.size > 0 || run.touched || run.settled) return
          this.log(`opencode: ended ${run.id}, which nobody had typed into and nobody was looking at`)
          kill(run.pty)
        })
    }, this.grace)
    run.idle.unref?.()
  }

  resize(run: Run, cols: number, rows: number): void {
    if (run.ended) return
    try {
      run.pty.resize(cols, rows)
      run.screen.resize(cols, rows)
    } catch {
      /* A resize the pty refuses is dropped rather than ending somebody's session over a number. */
    }
  }

  /**
   * Hand the program what the page's emulator sent. All of it reaches the
   * program — its questions have to be answered — and only what a person
   * typed marks the session as typed into (see `input.ts`).
   */
  type(run: Run, data: string): void {
    if (run.ended) return
    /* Kehikot is typing its own line at the prompt: the person's keys wait for its submit key (#751). */
    if (run.holding && typedByPerson(data)) {
      run.holding.push(data)
      return
    }
    if (typedByPerson(data)) {
      run.touched = true
      run.stirredAt = this.now()
      run.reminder.person(run.stirredAt)
      run.attendedAt = run.stirredAt
      run.typedAt = run.stirredAt
      /* What is at its prompt now, counted: what Compact and Clear wait on (see `readiness`). */
      const before = run.what === 'session' ? this.readiness(run) : null
      run.prompt = promptAfter(run.prompt, data, this.now(), this.program.escapedEnter)
      if (run.what === 'session' && this.readiness(run) !== before) void this.meter(run)
      /* The program reports a question being asked and never one being
         answered (program.ts). A person typing into a session that was
         waiting for them is that answer. A lone Esc is the exception: it
         dismisses the question without answering it, and the session still
         needs them. */
      if (run.state === 'needs-you' && data !== '\x1b') {
        /* What answered it went to the question, not to the prompt (OpenCode takes `y` with no Enter). */
        run.prompt = { chars: 0, sentAt: this.now() }
        this.become(run, 'working')
      }
      /* The person sent what they typed, to the prompt: the decision it was waiting on them for is answered. */
      if (run.prompt.sent) this.answered(run)
    }
    run.pty.write(data)
  }

  /** The person answered the session: the decision it was waiting on goes, here and in the record. */
  private answered(run: Run): void {
    run.decision = null
    if (run.settled) this.keepDecision(run.projectPath, run.settled, null)
    else this.changed()
  }

  /**
   * Keep a conversation's question in its record (`decision`), or take it away (null): from there it
   * is said when no run of it is (put away, after a restart). Nothing is started or typed for it.
   */
  private keepDecision(projectPath: string, id: string, decision: (TurnEnd & { at: number }) | null): void {
    const kept: KeptDecision | null = decision?.asks ? { at: decision.at, text: decision.asks.text, choices: [...decision.asks.choices] } : null
    const written = markSession(projectPath, id, (entry) => {
      if (JSON.stringify(entry.decision ?? null) === JSON.stringify(kept)) return false
      if (kept) entry.decision = kept
      else delete entry.decision
      return true
    })
    if (!written.ok) this.log(`opencode: ${written.error}`)
    this.recount(projectPath)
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
  /** What the installer ran and printed, kept to say why it failed; the whole of it is in the terminal. */
  private installs = new WeakMap<Run, { line: string; output: string }>()

  async install(asked: Extract<Opening, { what: 'install' }>, viewer: Viewer): Promise<Run | Refusal> {
    const running = this.runs.get(INSTALL)
    if (running) {
      this.attach(running, viewer, asked.cols, asked.rows, 'install')
      return running
    }
    const found = this.program.find()
    if (found.file && (await this.program.supports(found.file)).ok) {
      return { code: CLOSED.installed, why: `installed at ${found.file}` }
    }
    const { line } = this.program.install()
    let pty: Pty
    let screen: Screen
    try {
      screen = await this.options.screen(asked.cols, asked.rows)
      pty = await this.options.spawn('/bin/sh', ['-c', line], {
        cwd: home(),
        cols: asked.cols,
        rows: asked.rows,
        env: { ...this.program.installEnvironment(this.program.environment()), TERM },
      })
    } catch (error) {
      this.log(`opencode: the installer could not be started — ${error instanceof Error ? error.message : String(error)}`)
      return { code: CLOSED.failed, why: 'the installer could not be started on this machine' }
    }
    const run: Run = {
      what: 'install',
      id: INSTALL,
      settled: null,
      projectPath: '',
      cwd: '',
      projectId: null,
      restarting: false,
      place: null,
      at: null,
      key: null,
      label: '',
      asked: 0,
      touched: false,
      stirredAt: this.now(),
      printedAt: this.now(),
      attendedAt: this.now(),
      typedAt: 0,
      state: null,
      told: null,
      turnEnd: null,
      decision: null,
      reminder: turnReminder(),
      agents: new Map(),
      found: [],
      stateSince: this.now(),
      turned: false,
      seen: false,
      secret: null,
      notices: { left: NOTICES_AT_ONCE, at: this.now() },
      background: 0,
      joined: null,
      copyOf: null,
      unchecked: null,
      rested: false,
      trackedAt: this.now(),
      idle: null,
      startedAt: this.now(),
      pty,
      screen,
      viewers: new Set(),
      joining: new Map(),
      looking: new Set(),
      ended: false,
      token: null,
      doors: [],
      config: null,
      plugin: null,
      owned: false,
      kept: null,
      status: null,
      statusAt: 0,
      statusTaken: 0,
      idleAt: 0,
      prompt: emptyPrompt(),
    }
    this.runs.set(INSTALL, run)
    this.installs.set(run, { line, output: '' })
    this.log(`opencode: installing, on a press in the page — ${line}`)
    run.screen.write(`$ ${line}\r\n`)
    this.follow(run)
    this.attach(run, viewer, asked.cols, asked.rows, 'install')
    return run
  }

  /**
   * End a session because a person chose to. False when nothing by that id is
   * running. The OpenCode process in its pty ends with it; the conversation is kept, and its place
   * resumes it.
   */
  end(id: string): boolean {
    const run = this.find(id)
    if (!run) return false
    /* A person ended it: whatever it was doing, it was not cut off (`recover`). */
    this.markWorking(run.projectPath, run.settled, 'finished')
    kill(run.pty)
    return true
  }

  /**
   * A turn of a conversation ended: added to its step's record when it was started for one (stepRecord.ts,
   * protocol 2.124.0): what the agent's turn came to, from how it ended. Its
   * person's words are not read from OpenCode's record here (cutoff.ts), so there is no `said` row: the
   * record has the agent's line for every turn.
   */
  private recordTurn(run: Run, end: TurnEnd): void {
    if (!this.recorder || !run.token) return
    this.recorder.turn(run.settled ?? run.id, { token: run.token, end, words: null })
  }

  /** What a step's record is owed is added now (a test; the gap is the recorder's own otherwise). */
  recorderSettled(): Promise<void> {
    return this.recorder?.settle() ?? Promise.resolve()
  }

  /**
   * Stop a task this module started (`agent.tasks`'s `stop`, protocol 2.122.0, relayed for a module since
   * 2.125.0): by the id `start` answered or by the conversation's own. Its process ends as on a person's
   * End, and the conversation is kept. `gone` for a conversation no task here started; stopping one that
   * already stopped says `stopped`.
   */
  stopTask(asked: string): AgentTaskStopResult {
    const run = this.find(asked) ?? this.find(this.sessionOf(asked))
    const id = run ? run.id : asked
    if (!this.taskIds.has(asked) && !this.taskIds.has(id) && !(run?.settled && this.taskIds.has(run.settled))) return { outcome: 'gone', why: '' }
    if (!run || run.what !== 'session' || run.ended) return { outcome: 'stopped', why: '' }
    this.end(run.id)
    this.log(`opencode: stopped task ${run.settled ?? run.id}, as the host asked`)
    return { outcome: 'stopped', why: '' }
  }

  /** End everything: this process is stopping, and nothing it started may outlive it. */
  endAll(): void {
    for (const run of this.runs.values()) {
      kill(run.pty)
      /* This process is going: the session's folder goes now, not when the pty says it exited. */
      removeKit(run.plugin)
    }
  }
}

const INSTALL = 'install'
/** How much of the installer's output is kept to explain a failure. */
const INSTALL_LOG = 16_000

/** The process and everything it started: the group first, then the pty. */
function kill(pty: Pty): void {
  try {
    if (pty.pid > 1) process.kill(-pty.pid, 'SIGHUP')
  } catch {
    /* Already gone, or never had its own group. */
  }
  try {
    pty.kill()
  } catch {
    /* Same. */
  }
}

/* ------------------------------------------------------------------------ *
 * The one set of runs this process has, and the socket in front of it
 * ------------------------------------------------------------------------ */

const HELD = Symbol.for('kehikot.opencode.runs')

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
export function keptProjects(runs: Pick<Runs, 'know'>, options: Partial<Omit<KnownProjectsOptions, 'know'>> = {}): KnownProjects {
  return watchKnownProjects({
    module: ID,
    know: (path) => {
      const root = projectRoot(path)
      if (root.ok) runs.know(root.value)
    },
    ...options,
  })
}

/**
 * This module's message delivery loop (protocol `messageDelivery`): what it types into a session, and
 * whether its program takes a line typed during a turn. The protocol's loop does not poll the host (2.103.0):
 * it asks when the host knocks (`agent.delivery`), when a session is first listed, and every few minutes as a
 * safety. `sessions` is the runs' own list; the conformance test hands it one session to watch the loop idle.
 */
export function deliveryOf(runs: Runs, log: (line: string) => void = () => {}, sessions: () => DeliverySession[] = () => runs.deliverySessions(), ask: typeof askHost = askHost) {
  /* What the protocol's delivery keeps of a peek (2.163.0, `messages.peek`: every session due in one question), except for a conversation listed only for its question (`answersOnly`): what wakes
     that one is a word to it alone — the person's, or another conversation's once per question (#694, `answersQuestion`);
     never a module's notice. */
  const filter = (token: string, data: MessageReadResult): MessageReadResult => {
    if (!runs.answersOnly.has(token)) return data
    const once = runs.wakes.mayWakeFor(token)
    const messages = wakeMessages(data).filter((one) => answersQuestion(one, once))
    return { ...data, messages, unread: messages.length }
  }
  return messageDelivery({ module: 'kehikot.opencode', queues: false, sessions, filter, asker: ask, type: (key, text) => runs.deliver(key, text), resume: (key, text) => runs.resumeFor(key, text), log })
}

export function theRuns(log: (line: string) => void = () => {}): Runs {
  const held = globalThis as { [HELD]?: Runs }
  if (held[HELD]) return held[HELD]

  const runs = new Runs({
    log,
    /* node-pty under Node (Vite), Bun's own pty under Bun (`serve.ts`): `pty.ts` says why.
       Imported when first needed: the tests are about the deciding and must run without a pty. */
    spawn: async (file, args, options) => {
      const { spawnPty } = await import('./pty.ts')
      return spawnPty(file, args, { name: TERM, ...options })
    },
    screen: headless,
    services: askedProviders(ID),
    recorder: stepRecorder(),
  })
  held[HELD] = runs
  /* A message to a session idle at its prompt wakes it (protocol 2.43.0): the protocol's rule, typed through `wake`. */
  /* OpenCode's Enter steers a line typed during a turn INTO the turn; queueing it needs the person's
     leader chord (`<leader>return`, configurable). A message never steers a turn: a working session
     is typed into once it is back at its prompt (protocol 2.48.0, `queues: false`). */
  const delivery = deliveryOf(runs, log)
  /* The host's knock (`agent.delivery`, protocol 2.96.0) runs a look at once instead of waiting for the next one. */
  runs.delivery = delivery
  delivery.start()
  /* The projects this module keeps conversations in, from the host at start (protocol 2.76.0): delivery
     reaches an asleep conversation there before anybody opens that project again. */
  keptProjects(runs, { log }).start()
  /* A turn that ended without saying how is reminded once, typed in when idle (protocol 2.56.0). */
  const reminding = setInterval(() => runs.remindStalls(), REMIND_EVERY)
  ;(reminding as { unref?: () => void }).unref?.()
  /* The folders of sessions a process that stopped without ending them left behind: removed now (skills.ts). */
  try {
    const swept = sweepKits()
    if (swept) log(`opencode: removed ${swept} session folder${swept === 1 ? '' : 's'} a stopped process left behind`)
  } catch {
    /* Swept at the next start. */
  }

  /* Stopping, however it is asked. `exit` covers Vite's own handling of
     SIGTERM; the signals are here for when nothing else is listening. */
  process.on('exit', () => runs.endAll())
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.once(signal, () => {
      runs.endAll()
      if (process.listenerCount(signal) === 0) process.exit(0)
    })
  }
  return runs
}

/** The headless emulator behind a run, and the addon that writes its screen out. */
export async function headless(cols: number, rows: number): Promise<Screen> {
  const [xterm, addon] = await Promise.all([import('@xterm/headless'), import('@xterm/addon-serialize')])
  const { Terminal } = (xterm as unknown as { default?: typeof xterm }).default ?? xterm
  const { SerializeAddon } = (addon as unknown as { default?: typeof addon }).default ?? addon
  const terminal = new Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true })
  const serializer = new SerializeAddon()
  terminal.loadAddon(serializer as unknown as Parameters<typeof terminal.loadAddon>[0])
  return {
    write: (data, done) => terminal.write(data, done),
    resize: (c, r) => terminal.resize(c, r),
    serialize: () => serializer.serialize(),
    dispose: () => terminal.dispose(),
  }
}

/** The least a server has to be for this to attach to it (Vite's may be HTTP/2, which is not `http.Server`). */
export interface Upgradable {
  on(event: 'upgrade', listener: (request: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown
}

/** The path the socket answers on. */
export const SOCKET = '/session'

/**
 * Attach the socket to an HTTP server's upgrade event. `noServer`, because
 * the port is Vite's and a module is one origin: a second listener would make
 * this module's own socket cross-origin to its own page.
 */
export function serveSessions(server: Upgradable, port: number, log: (line: string) => void): void {
  const runs = theRuns(log)
  /* Where a session's program reports to: this server, on the port it really bound. */
  runs.port = () => port
  void (async () => {
    const { WebSocketServer } = await import('ws')
    const sockets = new WebSocketServer({ noServer: true })

    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)
      /* Vite's own HMR websocket shares this server. Anything not ours is left alone. */
      if (url.pathname !== SOCKET) return
      const gate = fenced({ origin: request.headers.origin, host: request.headers.host }, port)
      if (!gate.ok) {
        log(`opencode: refused an upgrade — ${gate.why}`)
        /* A bare 403. Which check failed is logged here and not sent. */
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
      sockets.handleUpgrade(request, socket, head, (ws) => {
        const held = hold(
          {
            open: () => ws.readyState === ws.OPEN,
            sendBytes: (data) => ws.send(data),
            sendText: (text) => ws.send(text),
            close: (code, reason) => ws.close(code, reason),
            terminate: () => ws.terminate(),
          },
          runs,
          log,
        )
        ws.on('message', (data: unknown, isBinary: boolean) => {
          if (!isBinary) held.heard(String(data))
        })
        ws.on('close', held.gone)
        ws.on('error', held.gone)
      })
    })
    log(`opencode: ready on ws://127.0.0.1:${port}${SOCKET}`)
  })().catch((error: unknown) => {
    log(`opencode: could not start — ${error instanceof Error ? error.message : String(error)}`)
  })
}

/**
 * The session socket on the BUILT server (`serve.ts`), as the protocol's `run` takes it: the same
 * `hold` as the dev server's, on Bun's own WebSocket. The fence is `run`'s `socketFence` — `fenced`
 * above in the protocol's words — and the ticket is still the first frame's. A binary frame from a
 * page is not read, as under `ws`.
 */
export function sessionSockets(port: () => number, log: (line: string) => void): {
  sockets: RunSockets<{ held: Held | null }>
  listening: (port: number) => void
} {
  const runs = theRuns(log)
  runs.port = port
  return {
    sockets: {
      paths: [SOCKET],
      data: () => ({ held: null }),
      open: (ws) => {
        ws.data.held = hold(
          {
            open: () => ws.readyState === 1,
            sendBytes: (data) => {
              ws.send(data)
            },
            sendText: (text) => {
              ws.send(text)
            },
            close: (code, reason) => ws.close(code, reason),
            terminate: () => ws.terminate(),
          },
          runs,
          log,
        )
      },
      message: (ws, message) => {
        if (typeof message === 'string') ws.data.held?.heard(message)
      },
      close: (ws) => ws.data.held?.gone(),
      refused: (why) => log(`opencode: refused an upgrade — ${why}`),
    },
    listening: (bound) => log(`opencode: ready on ws://127.0.0.1:${bound}${SOCKET}`),
  }
}

/**
 * One connection: silent, then admitted, then a viewer on a run.
 *
 * The two directions are told apart by the KIND of frame and not by anything
 * inside one. What the program prints goes to the page as binary and is
 * written to the emulator unread; what this module says to its own page is
 * text. A program cannot print its way into the second.
 */
/** One viewer's socket as `hold` needs it, whichever server holds it: `ws` under Vite, Bun's own under `serve.ts`. */
export interface Connection {
  open: () => boolean
  /** Bytes, sent as a binary frame: what the program printed. */
  sendBytes: (data: Uint8Array) => void
  /** Text: what this module says to its own page. */
  sendText: (text: string) => void
  close: (code: number, reason: string) => void
  terminate: () => void
}

/** What a server tells a held connection: a text frame heard, or the socket gone. */
export interface Held {
  heard: (text: string) => void
  gone: () => void
}

function hold(ws: Connection, runs: Runs, log: (line: string) => void): Held {
  let run: Run | null = null
  let admitted = false
  /* What arrives between admission and the run existing: the page sends its
     first resize a millisecond behind the opening frame. Read as a second
     opening frame it would be refused in the words for a wrong ticket — the
     race Terminal had and fixed. */
  const early: string[] = []

  const shut = (code: number, reason: string) => {
    try {
      ws.close(code, sayable(reason))
    } catch {
      try {
        ws.terminate()
      } catch {
        /* Gone. */
      }
    }
  }

  const viewer: Viewer = {
    output: (data) => {
      if (ws.open()) ws.sendBytes(Buffer.from(data, 'utf8'))
    },
    say: (message) => {
      if (ws.open()) ws.sendText(JSON.stringify(message))
    },
    close: shut,
  }

  const silent = setTimeout(() => {
    if (!admitted) shut(CLOSED.silent, 'nothing was said')
  }, MUST_SPEAK_WITHIN)

  const heard = (text: string) => {
    if (!admitted) {
      clearTimeout(silent)
      const said = opening(text)
      if (typeof said === 'string') {
        log(`opencode: ${said}`)
        shut(CLOSED.refused, said)
        return
      }
      admitted = true
      void (said.what === 'install' ? runs.install(said, viewer) : runs.open(said, viewer))
        .then((opened) => {
          if ('code' in opened) return shut(opened.code, opened.why)
          /* The socket ended while the run was starting. The run is not ended
             with it: it belongs to this process, and the page that comes back
             finds it. */
          if (!ws.open()) return runs.detach(opened, viewer)
          run = opened
          for (const waiting of early.splice(0)) heard(waiting)
        })
        .catch((error: unknown) => {
          log(`opencode: ${error instanceof Error ? error.message : String(error)}`)
          shut(CLOSED.failed, 'that could not be opened')
        })
      return
    }

    if (!run) {
      if (early.length < 64) early.push(text)
      return
    }

    /* Every frame after the first is an envelope: `d` is what the emulator
       sent (typing, and its own replies), `r` a resize, `w` whether the view
       is the one on screen, `c` a person's press of Compact or Clear (one of
       two words, typed only when the session is at its prompt), and anything
       else is dropped rather than typed into somebody's session. */
    let said: unknown
    try {
      said = JSON.parse(text)
    } catch {
      return
    }
    if (typeof said !== 'object' || said === null) return
    const frame = said as Record<string, unknown>
    if (typeof frame.d === 'string') return runs.type(run, frame.d)
    if (typeof frame.w === 'boolean') return runs.look(run, viewer, frame.w)
    if (frame.c === 'compact' || frame.c === 'clear') {
      const done = runs.command(run, frame.c)
      return viewer.say({ commanded: { which: frame.c, ok: done === true, ...(done === true ? {} : { why: done }) } })
    }
    if (typeof frame.r === 'object' && frame.r !== null) {
      const asked = frame.r as { cols?: unknown; rows?: unknown }
      runs.resize(run, size(asked.cols, 20, 500, 80), size(asked.rows, 5, 200, 24))
    }
  }

  const gone = () => {
    clearTimeout(silent)
    /* The viewer leaves. The run stays. */
    if (run) runs.detach(run, viewer)
  }
  return { heard, gone }
}
