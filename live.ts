import { reserveStart, releaseStart } from 'kehikot-agent-kit/record/attachment'
import { change as changeAttachment } from './recordStorage.ts'
import { ambiguousHome, attachedIds, SessionStarts, AttachmentConflict } from 'kehikot-agent-kit/record/belong'
import { decisionItem, type DecisionRecord } from 'kehikot-agent-kit/run/decisions'
import type { AgentMessage } from 'kehikot-module-protocol'
import { chatDecision, inboxDecisions, decisionRows, decisionPriority } from './decisions.ts'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { open as openFile, stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'

import { WAITING, saidName } from './names.ts'
import { serveSockets } from 'kehikot-agent-kit/serve/sockets'
import { CLOSED_ORPHANED, ORPHANED, type Top } from 'kehikot-agent-kit/serve/top'
import type { PostingAsked } from 'kehikot-agent-kit/serve/posting'
import { inFolders, resumeFolder, startFolder } from 'kehikot-agent-kit/serve/folder'
import { liveState } from 'kehikot-agent-kit/serve/live'
import { FactsPush } from 'kehikot-agent-kit/serve/facts-push'
import { QuestionWakes, answersQuestion } from 'kehikot-agent-kit/serve/answer-wake'
import { hadTurn } from 'kehikot-agent-kit/record/restart'
import { activityPlace, needsYouDetail, needsYouQuestion, type Waiting } from 'kehikot-agent-kit/serve/needs-you'
import { checkFolder } from './runFolder.ts'
import { PROJECT_ID, projectFile, readProjectFile } from 'kehikot-module-protocol'
import { PREPARE_SAYS } from 'kehikot-module-protocol'
import { restartOf, resumeLine } from 'kehikot-module-protocol'
import type { RunSockets } from 'kehikot-module-protocol/run'
import { workFactsOf, askHost, hostPlace as placeFromHost, messageDelivery, mintTicket, pasted, sameTicket, toolReporter, watchKnownProjects, type DeliverySession, type KnownProjects, type KnownProjectsOptions, startingHost, type ToolReporter } from 'kehikot-module-protocol/serve'
import type { Held as RestartEnds, DeliveryState, DoorPlace, MessageReadResult, RecordedPlaceResult, SessionFacts } from 'kehikot-module-protocol'
import { DECISION_EVENT, wakeMessages, RESEARCH_COMPLETE_EVENT, STALLED_EVENT, TURN_EVENTS, TURN_KINDS, TURN_REMINDER, toldReply, turnEnd, turnQuestion, turnReminder, type TurnEnd, type TurnKind, type TurnReminder } from 'kehikot-module-protocol'

import { emptyPrompt, type Prompt } from 'kehikot-agent-kit/page/input'
import { Gauges, contextOf, type Context, type Reported } from './meter.ts'
import { placeKey, readPlaceKey, spaceOf } from './place.ts'
import { placeSpace, type SpaceStep } from './spaces.ts'
import { extrasItem, type Extra } from 'kehikot-agent-kit/serve/extras-item'
import { cutOffs, cutOffWords, lastPrompt, midTurn } from './cutoff.ts'
import { LABEL_CHARS, PROGRAM, WORDS, headOf, home, learnSession, learnedSession, recordFile, type Able, type Active, type ActiveStatus, type Program, type Running, type State } from './program.ts'
import { PLACE_TOKEN, recordedFolder, assign, attach, born,  readsOnly, startedForSpace, byToken, follow, homeOf, isDetached, isPlaceless, placeAt, markSession, markSessions, note, projectRoot, readPlaces, readRefusedFolders, readSettings, recordedIds, sighted, tokenFor, type NamedPlace, type PlaceEntry, type Places } from './record.ts'
import { decisionReply, endReply, type AnswerWay, type Standing } from 'kehikot-agent-kit/serve/told'
import { readKeptGuards, writeKeptGuards } from './restarted.ts'
import { removeKit, sessionKit, sweepKits, writeUnguarded } from './skills.ts'
import { WorkQueueLookup, askedProviders, keptAt, type FindProviders } from './workQueue.ts'
import { sessionFlags, spaceRunRule, type SpaceRunRule } from './settings.ts'
import { extraFolders, refusedLine } from './folders.ts'

/** The project's flags without its chosen agent (protocol 2.126.0: one that only reads runs the plan agent). */
const withoutAgent = (flags: readonly string[]): string[] => flags.filter((one, i) => one !== '--agent' && flags[i - 1] !== '--agent')
import { configDirOf, freshToken, hostDoors, onStartingHost, withOwnDoor, hostPlace, type DoorsAsked, type HostPlace, type SessionDoor } from './doorConfig.ts'
import { AGENT_ID, AGENT_TYPE, FOUND_MOST, isResearch, taskLine, type Found, type Told } from './research.ts'
import { CLEAR, type GuardNeeds, context, guard, readTold, unguardedHook, type GuardAnswer, type HookAnswer, type Said, type Started } from './context.ts'
import type { PlacedGuard } from 'kehikot-module-protocol'
import { ID } from './manifest.ts'
import { ToolCalls } from 'kehikot-agent-kit/run/tool-calls'
import { stepRecorder } from 'kehikot-agent-kit/record/turns'
import { betweenTools } from 'kehikot-agent-kit/serve/between-tools'
import type { TurnRecorder } from 'kehikot-agent-kit/record/turns'
import type { AgentTaskStopResult, TaskStep } from 'kehikot-module-protocol'
import { fenced, sayable } from 'kehikot-agent-kit/run/fence'
export { type Fenced, fenced, sayable } from 'kehikot-agent-kit/run/fence'
import { size, readPlace, placeOf } from 'kehikot-agent-kit/run/place'
import { Watch, type Stated, type Unviewed, type WatchPort } from 'kehikot-agent-kit/run/watch'
import { Viewers, type ViewersPort } from 'kehikot-agent-kit/run/viewers'
import { heldNow } from 'kehikot-agent-kit/run/held'
import { Guards, Tokens, type GuardsPort, type TokensPort } from 'kehikot-agent-kit/run/tokens'
import { Restarts, type RestartsPort } from 'kehikot-agent-kit/run/restarts'
export { placeName, readPlace, placeOf } from 'kehikot-agent-kit/run/place'
import { type RecordedPlace, type Refusal, elsewhereOf, sameProject as kitSameProject } from 'kehikot-agent-kit/run/project'
export { type RecordedPlace, type Refusal, movedWord, runHome, type Elsewhere, elsewhereOf } from 'kehikot-agent-kit/run/project'
import { type ActivityRow, ACTIVITY_ITEMS, ACTIVITY_LABEL, ACTIVITY_DETAIL, ACTIVITY_STATE, ACTIVITY_ORDER, clip, endOf, needsYou } from 'kehikot-agent-kit/run/rows'
export { type ActivityRow, endOf, needsYou } from 'kehikot-agent-kit/run/rows'
import { type Pty, type Spawn, type Screen, type Viewer, kill, type Connection, type Held } from 'kehikot-agent-kit/run/pty'
export { type Pty, type Spawn, type Screen, type Viewer, type Connection, type Held } from 'kehikot-agent-kit/run/pty'

/** What git says of one folder's work (the protocol's `SessionFacts`). */
type WorkFacts = NonNullable<SessionFacts['work']>[number]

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
/** How much of the end of a transcript is read for it. */
const CUTOFF_TAIL = 1024 * 1024
/** How long a "resumed after a restart" line stays in the Inbox when nobody opens the conversation. */
const RESUMED_FOR = 24 * 60 * 60_000
/** How long after an Inbox line's `since` a conversation's going to work is still the program's own answer: the agent kit's. */
export { ENGAGED_GRACE } from 'kehikot-agent-kit/run/watch'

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
       * A task the host started with no place of its own (Jalez/kehikko#827): it is listed at the root it opens at, and
       * never made the root's own nor given it as its home. Never from a page.
       */
      placeless?: true
      /**
       * Protocol 2.117.0: the folder a new conversation runs in (a task's `folder`, the space's worktree), checked by
       * `startFolder`. Never from a page. A conversation recorded with one is resumed there whatever this says.
       */
      folder?: string
      cols: number
      rows: number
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

export interface Run {
  what: 'session' | 'install'
  /** The id it was opened under. */
  id: string
  /** The id the program recorded it under, once it has recorded anything. */
  settled: string | null
  /** The other chat visible while the terminal is away from its original conversation. */
  switchedTo?: string
  /** Invalidate pending context and tool replies even after a switch back. */
  switchVersion?: number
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
  /** A task started with no place (Jalez/kehikko#827): recorded as listed where it opened, with no home and not as its own. */
  placeless?: true
  /** Most recently asked question. The record owns pending and closed questions once settled. */
  decision: (TurnEnd & { at: number; id: string }) | null
  unfiled?: NonNullable<Run['decision']>[]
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
  /** The clock on an untouched, unrecorded run nobody is watching (see `UNTOUCHED_GRACE`): what cancels it. */
  idle: (() => void) | null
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
  /**
   * The project's other folders it was started with (its config's `external_directory`, folders.ts):
   * what "applies when the session restarts" compares against. Absent for a run started with none.
   */
  folders?: string[]
  /** Why folders on the project's list were not given to it when it was started (folders.ts `refusedFolders`). */
  leftOut?: string[]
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

/** Whether a run belongs to the project at `root` (the kit's `sameProject`, which says how): the project's id and whether its folder is there, read off this disk. */
export const sameProject = (run: { projectPath: string; projectId: string | null }, root: string, id: string | null = null, idAt: (projectPath: string) => string | null = projectIdAt, there: (path: string) => boolean = existsSync): boolean =>
  kitSameProject(run, root, id, idAt, there)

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
const placedKeys = new Map<string, string>()

/** A key given to a conversation placed here (here.ts). */
export function rememberPlaced(token: string, projectPath: string): void {
  placedKeys.delete(token)
  placedKeys.set(token, projectPath)
  while (placedKeys.size > 500) placedKeys.delete(placedKeys.keys().next().value!)
}

/**
 * The COMPLETE list of the sessions whose state is known, most urgent first: needs you,
 * working, then finished by recency. A session with no state said is not in it. More than
 * 64 are cut from the end (the finished, oldest first). The label is clipped here, since
 * the protocol refuses a long one; a place with more than 16 parts leaves them out and
 * keeps the epic and the kehikko.
 */
export function activityRows(runs: Iterable<Run>, project: string | null = null, unviewed: Iterable<Unviewed> = [], more: Iterable<ActivityRow> = []): ActivityRow[] {
  const rows = liveActivity(runs, project)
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
    if (project !== null && row.project !== project) continue
    /* What a conversation said its finished turn was (`tellAdopted`, #748) stands for the plain finished line its state makes. */
    const plain = said.has(row.id) && row.state === 'done' && row.session === row.id ? rows.findIndex((one) => one.id === row.id && one.state === 'done' && !one.event) : -1
    if (plain >= 0) {
      rows[plain] = row
      continue
    }
    if (said.has(row.id)) continue
    said.add(row.id)
    rows.push(row)
  }
  rows.sort((a, b) => decisionPriority(a) - decisionPriority(b) || ACTIVITY_ORDER[a.state] - ACTIVITY_ORDER[b.state] || b.since - a.since || a.id.localeCompare(b.id))
  return rows.slice(0, ACTIVITY_ITEMS)
}

function liveActivity(runs: Iterable<Run>, project: string | null): ActivityRow[] {
  const rows: ActivityRow[] = []
  for (const run of runs) {
    if (run.what !== 'session' || run.ended) continue
    /* One project's only, for a follower that asked for one; a page asks for every project's
       and each row says its own (`project`). */
    if (project !== null && !sameProject(run, project)) continue
    /* Its place, always (the kit's `activityPlace`): the space by its whole path, and the kehikko. */
    if (run.switchedTo) continue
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
    /* Before OpenCode assigns a durable session id there is no address for Inbox replies. */
    for (const question of run.unfiled ?? []) {
      rows.push({
        id: decisionItem(run.id, question.id),
        state: 'attention',
        label: clip(question.label ?? '', ACTIVITY_LABEL),
        ...(placed ? { place } : {}),
        since: question.at,
        detail: clip(question.detail, ACTIVITY_DETAIL),
        event: DECISION_EVENT,
        session: run.id,
        project: run.projectPath,
      })
    }
    if (end?.event === DECISION_EVENT) continue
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
  return rows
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

/** Only the sole attached session can represent a place in the Inbox. */
export function placeEntryFor(places: Places, id: string): PlaceEntry | null {
  const key = homeOf(places, id)
  if (!key) return null
  const ids = attachedIds(places, key)
  return ids.length === 1 && ids[0] === id ? places.places[key]! : null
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
 *  - **`<session>:decision:<id>`**: every open question and recent closures.
 *  - **`resumed:<session>`, finished**: the conversation was working when a restart cut it off,
 *    and was woken in the background and told so — until the person has it on screen, or a day.
 */
export function recordRows(places: Places, projectPath: string, now: number, titles: ReadonlyMap<string, string> = new Map()): ActivityRow[] {
  const rows: ActivityRow[] = []
  for (const [id, entry] of Object.entries(places.sessions)) {
    if (entry.ignored) continue
    const at = placeEntryFor(places, id)
    const place = rowPlace(at)
    rows.push(...decisionRows(entry, projectPath, id, place, now))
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
  /* A place that holds conversations besides its own, that will not leave by themselves (the agent kit's `extrasItem`). */
  for (const [key, entry] of Object.entries(places.places)) {
    const listed = entry.sessions.filter((id) => Object.hasOwn(places.sessions, id) && !places.sessions[id]!.ignored)
    if (listed.length < 2) continue
    const isRunId = (id: string) => Boolean(places.sessions[id]!.task && !places.sessions[id]!.kept)
    const lastOf = (id: string) => {
      const at = Date.parse(places.sessions[id]!.lastActive ?? places.sessions[id]!.added)
      return Number.isFinite(at) ? at : null
    }
    /* What the place opens (`openStep`): its own, else the most recently active one a person put there. */
    const opens = entry.own && listed.includes(entry.own) ? entry.own : [...listed].filter((id) => !isRunId(id)).sort((a, b) => (lastOf(b) ?? 0) - (lastOf(a) ?? 0))[0]
    const extras: Extra[] = listed
      .filter((id) => id !== opens)
      .map((id) => {
        const one = places.sessions[id]!
        const doing = one.working || one.stated?.state === 'working' ? 'working' : one.stated?.state === 'needs-you' || one.decision ? 'needs-you' : null
        return { id, title: saidName({ label: one.title || one.label || titles.get(id) || '', projectPath, id, started: Date.parse(one.added) }), lastActive: lastOf(id), doing, run: isRunId(id) } as Extra
      })
      .sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0))
    const lasting = extras.filter((one) => !one.run).map((one) => Date.parse(places.sessions[one.id]!.added)).filter(Number.isFinite)
    const words = placeSpace(entry).replace(/^space /, '')
    const item = extrasItem({ key, place: { ...entry, kehikko: entry.kehikko?.key ? { key: entry.kehikko.key } : null }, name: entry.epic === null ? 'Root' : words.charAt(0).toUpperCase() + words.slice(1), extras, since: lasting.length ? Math.min(...lasting) : now, project: projectPath, now })
    if (item) rows.push(item)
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
 * of: the agent kit's (`Unviewed`, run/watch), in the shape the Claude module shares. OpenCode runs
 * none: `active` never lists a `background` kind, so this list stays empty.
 */
export type { Unviewed } from 'kehikot-agent-kit/run/watch'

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
  /** Whether a command posts a text that names another project (a test's own); absent: the kit's check, asked of the host. */
  posting?: GuardNeeds['posting']
  /** Asks the host for a session's doors and the modules on its kehikko (`hostPlace`), for what a session is told (context.ts); a test stands one in. */
  place?: (asked: DoorsAsked) => Promise<HostPlace | null>
  /** How a session's skills are fetched from the modules on its kehikko; a test stands one in. */
  fetch?: typeof fetch
  /** Where a session's folder (`OPENCODE_CONFIG_DIR`) is made; this user's temporary folder by default. */
  configBase?: string
  /** The host that started this module (`startingHost`, protocol 2.95.0): every door a session is given is on its stable address. From the start environment by default; a test names one. Null: nobody started it. */
  host?: string | null
  /** Tells the host of tool calls (`toolReporter`); a test stands one in. */
  tools?: ToolReporter
  /** Asks the host who provides the work queue (`askedProviders`, protocol 2.81.0); a test stands one in. Absent: none is provided. */
  services?: FindProviders
  /** Adds a step's conversation's turns to the step's record (the agent kit's `stepRecorder`, protocol 2.124.0). Absent: nothing is recorded. */
  recorder?: TurnRecorder | null
  /** How long `startTask` waits for OpenCode to take a task's brief (`TASK_WAIT`); a test gives less. */
  taskWait?: number
}

/**
 * Every run this process holds. A class so that a test can have one of its
 * own with a stand-in pty; the server has exactly one (see `theRuns`).
 */
/** How long before a conversation OpenCode had no title for is asked again (`learnTitles`). */
const TITLE_AGAIN = 60_000

export class Runs {
  readonly runs = new Map<string, Run>()
  /** What adds a step's conversation's turns to the step's record (the agent kit's `stepRecorder`); null for none. */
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
  private readonly resolving = new Map<string, Promise<Top | Refusal | null>>()
  private readonly launches = new SessionStarts<Run | Refusal>()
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
  /** The background watch and what it recovers after a restart (the kit's `Watch`, over `watchPort`). */
  private readonly watched: Watch<Run, Places>
  /** Who has a run on screen, the pages following along, and what a person's keys and looks do (the kit's `Viewers`, over `viewersPort`). */
  private readonly viewed: Viewers<Run, Places, Follower, Notice, Showing>
  /** Where each token was started, what it was told, and what a host is answered about it (the kit's `run/tokens`). */
  private readonly tokens: Tokens<Run, Places, NamedPlace, Said, WorkFacts>
  /** The guards kept for each token's session (the kit's `Guards`). */
  private readonly guards: Guards<Run, Places, PlacedGuard, GuardAnswer | typeof CLEAR>
  /** What would start differently now, and a restart on a person's press (the kit's `run/restarts`). */
  private readonly restarts: Restarts<Run, Places, SessionDoor, Active>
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
  /** The Inbox lines the projects' records hold besides the sessions' states (`recordRows`), by project. */
  private readonly extras = new Map<string, ActivityRow[]>()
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

  private toolCalls: ToolCalls | null = null
  /** When each session last called a tool, told to the host (the agent kit's `run/tool-calls`). Made at first use: `host()` reads the options. */
  private get calls(): ToolCalls {
    return (this.toolCalls ??= new ToolCalls(this.options.tools ?? (this.host() === null ? null : toolReporter({ module: ID }))))
  }

  /** One tool call of the session a hook's token names. Whatever goes wrong here is never the hook's trouble: its answer stands. */
  private called(token: string | null, phase: 'pre' | 'post'): void {
    try {
      if (token && PLACE_TOKEN.test(token) && this.startedOf(token)) this.calls.note(token, phase)
    } catch (error) {
      this.log(`opencode: a tool call could not be told to Kehikot — ${error instanceof Error ? error.message : String(error)}`)
    }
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
    this.watched = new Watch(this.watchPort(), { projects: this.projects, unviewed: this.unviewed, extras: this.extras })
    this.viewed = new Viewers(this.viewersPort(), { followers: this.followers, activityIs: this.activityIs, held: this.held, stated: this.stated, showing: this.showing, feeding: this.feeding, projects: this.projects, unviewed: this.unviewed })
    this.tokens = new Tokens(this.tokensPort(), { issued: this.issued, placed: placedKeys, unviewed: this.unviewed })
    this.guards = new Guards(this.guardsPort(), this.guardsKept)
    this.restarts = new Restarts(this.restartsPort())
    const meterEvery = options.meterEvery === undefined ? METER_EVERY : options.meterEvery
    if (meterEvery !== null) setInterval(() => this.meters(), meterEvery).unref?.()
    this.workQueue = new WorkQueueLookup(options.services ?? (async () => []), options.services ? keptAt(join(configDirOf(options.configBase), 'work-queue.json')) : null, this.now)
    /* What a running session's guard hook says when Kehikot is away follows the work queue now named. */
    this.workQueue.onChange((queue) => {
      const line = unguardedHook(queue)
      for (const run of this.runs.values()) if (run.plugin && !run.ended) writeUnguarded(run.plugin, line)
    })
  }

  /*
   * The background watch, and what it recovers after a restart: the agent kit's (`Watch`, run/watch). Runs keeps
   * what is called from elsewhere in this file, and by the tests.
   */

  /** Whether an asking about background sessions is due or under way. */
  get watching(): boolean {
    return this.watched.watching
  }

  /** Watch the background sessions of this project's places from now on (the kit's `know`). */
  know(projectPath: string): void {
    this.watched.know(projectPath)
  }

  /** The look at what a restart cut off in this project, when one was begun (for a test, and for `start`). */
  recovered(projectPath: string): Promise<void> {
    return this.watched.recovered(projectPath)
  }

  /** Read the transcripts of this project's conversations for background tasks that were cut off or failed (the kit's `readCutOffs`). */
  readCutOffs(projectPath: string, now = false): Promise<void> {
    return this.watched.readCutOffs(projectPath, now)
  }

  /** The newest prompt the person typed in a conversation, as its record says (`lastPrompt`; a test says it here). */
  heardPrompt(id: string, at: number): void {
    this.watched.heardPrompt(id, at)
  }

  /** Whether the person has been in a conversation since `since` (the kit's `engagedAfter`). */
  engagedAfter(projectPath: string, id: string, since: number, working: boolean, sent = false): boolean {
    return this.watched.engagedAfter(projectPath, id, since, working, sent)
  }

  /** The Inbox lines of a project's record, read again; said where they changed. */
  private recount(projectPath: string): void {
    this.watched.recount(projectPath)
  }

  /** What OpenCode calls the conversations a space holds beside its own, for their Inbox line (`recordRows`), the newest few thousand. */
  private readonly programTitles = new Map<string, string>()
  /** When each of those was last asked of OpenCode, so one it has no title for yet is asked again only now and then. */
  private readonly titlesAsked = new Map<string, number>()
  /** The asking under way, by project. */
  private readonly titling = new Map<string, Promise<void>>()

  /**
   * Ask OpenCode what it calls the conversations a space holds beside its own where the record has no
   * name for them (one connected with `/kehikot-here`): the Inbox lines are read again once it says.
   */
  private learnTitles(places: Places, projectPath: string): void {
    const now = Date.now()
    const ids = Object.values(places.places)
      .filter((entry) => entry.sessions.length > 1)
      .flatMap((entry) => entry.sessions)
      .filter((id) => !places.sessions[id]?.label && !this.programTitles.has(id) && now - (this.titlesAsked.get(id) ?? 0) > TITLE_AGAIN)
    if (ids.length === 0) return
    for (const id of ids) this.titlesAsked.set(id, now)
    const asking = this.program.sessions(projectPath, ids).then(
      (listed) => {
        let learned = false
        for (const one of listed) {
          if (!one.label || this.programTitles.get(one.id) === one.label) continue
          this.programTitles.delete(one.id)
          this.programTitles.set(one.id, one.label)
          learned = true
        }
        while (this.programTitles.size > 4096) this.programTitles.delete(this.programTitles.keys().next().value!)
        while (this.titlesAsked.size > 4096) this.titlesAsked.delete(this.titlesAsked.keys().next().value!)
        if (learned) this.recount(projectPath)
      },
      (error: unknown) => this.log(`opencode: what OpenCode calls the other conversations of a space could not be read — ${error instanceof Error ? error.message : String(error)}`),
    )
    this.titling.set(projectPath, asking)
  }

  /** A project's Inbox lines read again now, once OpenCode has said what it calls the conversations they name. */
  async inboxOf(projectPath: string): Promise<ActivityRow[]> {
    this.recount(projectPath)
    await this.titling.get(projectPath)
    return this.activity(projectPath)
  }

  /** Keep the record's `working` mark with what a conversation is doing (the kit's `markWorking`). */
  private markWorking(projectPath: string, id: string | null, state: State | null, held = true, waking = 0): void {
    this.watched.markWorking(projectPath, id, state, held, waking)
  }

  /** Have the next asking due, if there is a view to ask about and none is due or under way. */
  private keepWatching(): void {
    this.watched.keepWatching()
  }

  /** Ask the program what the background sessions are doing, now (the kit's `watch`). */
  watch(): Promise<void> {
    return this.watched.watch()
  }

  /**
   * What the kit's watch needs of this module. OpenCode's own notes on it:
   *
   * - An OpenCode session started here is a child of this process (see `fresh` in program.ts), so a restart of the
   *   module or of Kehikot ends it (`recover`). OpenCode has no background to wake it in unasked: `wake` opens it in
   *   this module's own terminal with nobody watching.
   * - Its list of processes is which process was started on each conversation (its processes by `--session` in
   *   `ps`, `active` in program.ts), which says no state. In the Claude module a view runs `claude attach`, which
   *   runs no hooks; OpenCode has no such view, so the views' part of the watch never applies.
   * - `/clear` typed in a session starts a new conversation in the same job (the handle stays; the session id is
   *   new — measured on 2.1.310): `moveTo` records it as the place's session, as `track` does for a session in a
   *   terminal here.
   * - OpenCode carries a conversation on under its own id (`headOf`).
   */
  private watchPort(): WatchPort<Run, Places> {
    return {
      every: this.watchEvery,
      setting: RESUME_SETTING,
      now: () => this.now(),
      log: (line) => this.log(`opencode: ${line}`),
      schedule: (run, ms) => {
        const timer = setTimeout(run, ms)
        timer.unref?.()
        return () => clearTimeout(timer)
      },
      runs: () => this.runs.values(),
      find: (id) => this.find(id),
      followed: () => this.followers.size,
      say: (stated) => {
        /* Back at work: what it said its last turn was is over (`tellAdopted`). */
        if (stated.state === 'working') this.toldAdopted.delete(stated.session)
        for (const follower of this.followers) follower.state(stated)
      },
      changed: () => this.changed(),
      noticeOf: (one) => this.noticeOf(one),
      placed: (run, listed, at) => this.placed(run, listed, at),
      become: (run, state) => this.become(run, state),
      entered: (projectPath, id, state) => this.entered(projectPath, id, state),
      statedOf: (id) => this.stated.get(id),
      moveTo: (run, session, running) => this.moveTo(run, session, running),
      wake: (projectPath, id, at) => this.start(projectPath, id, { what: 'session', projectPath, projectId: projectIdAt(projectPath), place: placeOf(at), session: id, unwatched: true, cols: 120, rows: 40 }),
      located: () => this.program.find().file,
      running: (file) => this.running(file),
      settled: (projectPath, id) => this.program.settled(projectPath, id, 0),
      heads: async (projectPath, ids, live) => {
        const held = new Map((await this.program.sessions(projectPath, ids)).map((one) => [one.id, one]))
        return new Map(ids.map((id) => [id, headOf(id, held, live)]))
      },
      read: (projectPath) => readPlaces(projectPath),
      mark: (projectPath, id, edit) => markSession(projectPath, id, edit),
      markAll: (projectPath, edits) => markSessions(projectPath, edits),
      resumes: (projectPath) => readSettings(projectPath).resumeCutOff,
      entryOf: (places, id) => placeEntryFor(places, id),
      idsOf: (places) => recordedIds(places),
      rows: (places, projectPath, now) => {
        this.learnTitles(places, projectPath)
        return recordRows(places, projectPath, now, this.programTitles)
      },
      transcript: (projectPath, id) => recordFile(projectPath, id),
      stat: (file) => stat(file),
      tail: (file) => tailOfFile(file, CUTOFF_TAIL),
      cutOffs: (tail) => cutOffs(tail),
      lastPrompt: (tail) => lastPrompt(tail),
      midTurn: (tail) => midTurn(tail),
    }
  }

  /** What the kit's viewers need of this module: the watch's port, and the rest of what stays here. */
  private viewersPort(): ViewersPort<Run, Places, Notice> {
    return {
      ...this.watchPort(),
      grace: this.grace,
      quiet: this.quiet,
      stale: this.stale,
      heldWait: this.heldWait,
      escapedEnter: () => this.program.escapedEnter,
      /* OpenCode takes `y` with no Enter: what answered a question went to it, not to the prompt. */
      answersWithoutEnter: true,
      isId: (id) => this.program.isId(id),
      sameProject: (run, root, id) => sameProject(run, root, id),
      sessions: () => this.sessions(),
      activity: (project) => this.activity(project),
      meter: (run, viewer) => this.meter(run, viewer),
      readiness: (run) => this.readiness(run),
      settle: (run) => this.settle(run),
      foldersChanged: (run) => this.foldersChanged(run),
      /* A task's brief: held whether or not it has been recorded, and asking the person something first until it is taken. */
      holds: (run) => Boolean(run.briefed),
      keeps: (run) => Boolean(run.briefed) && !hadTurn(run),
      typed: (run, at) => run.reminder.person(at),
      know: (projectPath) => this.watched.know(projectPath),
      kick: () => this.watched.kick(),
      keepWatching: () => this.watched.keepWatching(),
      recount: (projectPath) => this.watched.recount(projectPath),
      toldResumed: (run) => this.watched.toldResumed(run),
      root: (projectPath) => projectRoot(projectPath),
      sight: (projectPath, id, via, now, label) => sighted(projectPath, id, via, now, label),
    }
  }

  /** What the kit's tokens need of this module: the watch's port, the record's readers and where a token's words are kept. */
  private tokensPort(): TokensPort<Run, Places, NamedPlace, Said, WorkFacts> {
    return {
      ...this.watchPort(),
      isId: (id) => this.program.isId(id),
      isToken: (token) => PLACE_TOKEN.test(token),
      root: (projectPath) => projectRoot(projectPath),
      placeKey: (place) => placeKey(place),
      placeAt: (places, key) => placeAt(places, key),
      homeOf: (places, id) => homeOf(places, id),
      byToken: (places, token) => byToken(places, token),
      /* The task's run, before the record has its step. */
      stepOf: (run, conversation) => (run && (run.settled ?? run.id) === conversation ? run.step : undefined),
      standing: (run) => this.standing(run),
      exists: (path) => existsSync(path),
      work: (folder, project) => workFactsOf(folder, { project }),
      toldFile: (token) => this.toldFileOf(token),
      readTold: (file) => readTold(file),
    }
  }

  /** What the kit's guards need of this module: where a token's guards are kept, and context.ts's `guard`. */
  private guardsPort(): GuardsPort<Run, Places, PlacedGuard, GuardAnswer | typeof CLEAR> {
    return {
      ...this.watchPort(),
      /* In the session's own folder, for a token this module gives out: none while it is not known. */
      guardsFile: (token) => this.keptGuardsFile(token),
      readGuards: (file) => readKeptGuards(file),
      writeGuards: (file, guards) => writeKeptGuards(file, guards),
      guarded: (session, token, input, direct, posting) =>
        guard(
          { session, token, call: input, direct, posting },
          {
            program: this.program,
            startedOf: (one) => this.startedOf(one),
            host: (asked) => (this.options.place ?? hostPlace)(asked),
            keptGuards: (one) => this.keptGuards(one),
            keepGuards: (one, guards) => this.keepGuards(one, guards),
            ...(this.options.posting ? { posting: this.options.posting } : {}),
          },
        ),
      guardsWhat: 'call',
    }
  }

  /** What the kit's restarts need of this module: the project's folders, the host's doors and the program's list. */
  private restartsPort(): RestartsPort<Run, Places, SessionDoor, Active> {
    return {
      ...this.watchPort(),
      folders: (projectPath) => extraFolders(readSettings(projectPath).folders, projectPath),
      doorsAt: (run, kehikko) => (this.options.doors ?? hostDoors)({ projectPath: run.projectPath, projectId: run.projectId, token: run.token, kehikko }),
      withOwn: (doors, token) => withOwnDoor(doors, this.host(), token) ?? doors,
      listing: { located: () => this.program.find().file, supports: (file) => this.program.supports(file), active: (file) => this.program.active(file) },
    }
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

  private canDeliver(run: Run): boolean {
    if (run.switchedTo || !run.settled) return false
    const read = readPlaces(run.projectPath)
    if (!read.ok) return false
    const id = run.settled
    return (isPlaceless(read.value, id) || Boolean(placeEntryFor(read.value, id))) &&
      (!run.token || read.value.sessions[id]?.token === run.token)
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
      if (run.switchedTo) held.add(run.switchedTo)
      if (run.rested || !this.canDeliver(run)) continue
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
  deliver(key: string, text: string, messages: readonly AgentMessage[] = []): boolean {
    const run = this.runOf(key)
    if (run && !this.canDeliver(run)) return false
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
    const session = run.settled
    if (session && messages.some(one => one.answerItem)) this.resolve(run.projectPath, session, entry => inboxDecisions(entry, session, messages, now))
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
      if (run.what !== 'session' || run.ended || run.rested || run.switchedTo) continue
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
  async resumeFor(key: string, text: string, messages: readonly AgentMessage[] = []): Promise<boolean> {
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
      if (this.standing(run).state === 'idle') return this.deliver(run.settled ?? run.id, text, messages)
      await new Promise((done) => setTimeout(done, 500))
    }
    return false
  }

  /** The titles of the tasks started here, by conversation (`entitle`). */
  private readonly titles = new Map<string, string>()

  /** A conversation's label: its program's, except that a task's title (held here, or kept in its record) stands before its first prompt, the brief. */
  titled(session: string, known: { label: string; firstPrompt?: string } | undefined, kept?: { title?: string }): string {
    const given = this.titles.get(session) ?? kept?.title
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
    const run = this.find(asked)
    return run?.switchedTo ? asked : run?.settled ?? learnedSession(asked) ?? asked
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
  private async topOf(projectPath: string, id: string): Promise<Top | Refusal | null> {
    const top = await this.program.topOf(projectPath, id).catch(() => null)
    if (!top || 'orphan' in top) {
      if (top) this.log(`opencode: ${id} is a sub-agent's conversation and the one that spawned it is not on this computer — nothing was started`)
      return top
    }
    if (top.id === id) return top
    const known = (await this.program.sessions(projectPath, [top.id])).find((one) => one.id === top.id)
    const moved = follow(projectPath, id, top.id, { label: known?.label, lastActive: known?.lastActive })
    if (!moved.ok) return { code: CLOSED.refused, why: moved.error }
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
    if (!asked.session) {
      const read = readPlaces(projectPath)
      if (!read.ok) return { code: CLOSED.refused, why: read.error }
      const attached = attachedIds(read.value, placeKey(asked.place))
      if (attached.length > 1) return { code: CLOSED.refused, why: new AttachmentConflict().message }
      if (attached.length) asked = { ...asked, session: attached[0]! }
    }
    this.know(projectPath)

    /* A sub-agent's conversation recorded as the place's (the kit's rule, the same in every agent module): never
       resumed by itself but as the conversation that spawned it, which the record is rewritten to; one whose parent
       is not here is said in plain words. */
    if (asked.session && !this.find(asked.session)) {
      const key = JSON.stringify([projectPath, asked.session])
      const lookup = this.resolving.get(key) ?? this.topOf(projectPath, asked.session)
      this.resolving.set(key, lookup)
      const top = await lookup.finally(() => {
        if (this.resolving.get(key) === lookup) this.resolving.delete(key)
      })
      if (top && 'code' in top) return top
      if (top && 'orphan' in top) return { code: CLOSED.orphaned, why: ORPHANED }
      if (top && top.id !== asked.session) {
        viewer.say({ session: top.id })
        asked = { ...asked, session: top.id }
      }
    }

    const running = asked.session ? this.find(asked.session) : null
    if (running) {
      if (running.switchedTo) return { code: CLOSED.refused, why: 'This terminal switched conversations. Close it before reopening the original conversation.' }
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
      const release = () => this.starting.delete(id)
      void started.then(release, release)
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

  /** Whether `run` is the project's at `root`, following its folder when it moved (the kit's `claim`). */
  claim(run: Run, root: string, id: string | null = null): boolean {
    return this.viewed.claim(run, root, id)
  }

  /** A conversation this module did not start was reported in a project: listed as not yet assigned (the kit's `sighted`). */
  sighted(projectPath: string, id: string, via: 'hook' | 'agents', label = ''): boolean {
    return this.viewed.sighted(projectPath, id, via, label)
  }

  /** What a framed page has open, as it says (`POST /api/showing`; the kit's `show`). */
  show(page: string, showing: Omit<Showing, 'since'> | null): boolean {
    return this.viewed.show(page, showing)
  }

  /** A page's feed opened (`GET /api/feed?page=…`): what it shows is kept until its last feed closes (the kit's `feeds`). Returns the close. */
  feeds(page: string): () => void {
    return this.viewed.feeds(page)
  }

  unshow(page: string): void {
    this.viewed.unshow(page)
  }

  /** The places a page has on screen in this project, with this module's container there (the kit's `showingIn`). */
  showingIn(projectPath: string): Showing[] {
    return this.viewed.showingIn(projectPath)
  }

  /** Every page following this project reads its list again (the kit's `told`). */
  told(projectPath: string, assigned?: { key: string; session: string }): void {
    this.viewed.told(projectPath, assigned)
  }

  /** The projects this server has been told of (by a page, an open or a report), resolved. */
  knownProjects(): string[] {
    return this.watched.knownProjects()
  }

  /** Remember where a token was given out (the kit's `issue`). */
  private issue(token: string, started: Started): void {
    this.tokens.issue(token, started)
  }

  /** Where the conversation behind a token was started (the kit's `startedOf`). Null for a token this module never gave out. */
  startedOf(token: string): Started | null {
    if (this.switchedToken(token)) return null
    return this.tokens.startedOf(token)
  }

  /** The names of the doors the conversation behind a token was started with, when known (the kit's `doorNamesOf`). */
  doorNamesOf(token: string): string[] | null {
    return this.tokens.doorNamesOf(token)
  }

  /** The skills folder of the session behind a token, while it runs: what its context lists (the kit's `kitOf`). */
  kitOf(token: string): string | null {
    return this.tokens.kitOf(token)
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
    let addressed: string | null = null
    if (event === 'UserPromptSubmit' && prompt && token && this.program.isId(session)) {
      const project = this.decisionProject(token)
      if (project) {
        const result = markSession(project, session, entry => {
          addressed = entry.token === token ? chatDecision(entry, prompt, this.now()) : null
          return addressed !== null
        })
        if (!result.ok) {
          this.log(result.error)
          addressed = null
        } else if (addressed) this.recount(project)
      }
    }
    const notes = await context(
      { event, session, token },
      {
        program: this.program,
        startedOf: (one) => this.startedOf(one),
        current: () => !stale(),
        host: async (asked) => {
          if (stale()) return null
          const answer = await (this.options.place ?? hostPlace)(asked)
          if (stale()) return null
          if (answer?.messages && token) this.received(token, answer.messages)
          return answer
        },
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
    if (stale()) return null
    if (!addressed) return notes
    const additionalContext = [notes?.hookSpecificOutput.additionalContext, addressed].filter(Boolean).join('\n')
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }
  }

  private keepGuards(token: string, guards: PlacedGuard[]): void {
    this.guards.keepGuards(token, guards)
  }

  /** The guards kept for a token's session: this process's, else those a process before it kept on disk (the kit's `keptGuards`). */
  private keptGuards(token: string): { at: number; guards: PlacedGuard[] } | null {
    return this.guards.keptGuards(token)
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

  /** What the conversation behind a token was last told (context.ts), in words; null when nothing is kept (the kit's `toldOf`). */
  toldOf(token: string): Said | null {
    return this.tokens.toldOf(token)
  }

  /** What a conversation of this project was last told, for the page's "What this conversation was told" (the kit's `toldFor`). */
  toldFor(projectPath: string | null, session: string): Said | null {
    return this.tokens.toldFor(projectPath, session)
  }

  /** The place a token's conversation belongs to, as the record says — what a Kehikot door is told (the kit's `placeOf`). */
  placeOf(token: string, projectPath: string | null): RecordedPlace | null {
    if (this.switchedToken(token)) return null
    return this.tokens.placeOf(token, projectPath)
  }

  /** What a restart of this module would end now, for the host's `HELD_PATH` (protocol 2.195.0): counts, nothing else. */
  restartEnds(): RestartEnds {
    return heldNow({ now: () => this.now(), runs: () => this.runs.values(), standing: (run) => this.standing(run), holds: (run) => Boolean(run.briefed) })
  }

  /** What the host is answered about a token (`/api/kehikot/place`, the kit's `recordedPlace`). */
  async recordedPlace(token: string, projectPath: string | null, facts = false): Promise<RecordedPlaceResult> {
    if (this.switchedToken(token)) return { ok: true, place: null }
    const result = await this.tokens.recordedPlace(token, projectPath, facts)
    if (result.place && this.placeOf(token, projectPath)?.conversation !== result.place.conversation) return { ok: true, place: null }
    return result
  }

  /** Which doors a running session would be given now that it was not, and which it has that its kehikko no longer holds (the kit's `doorsChanged`). */
  async doorsChanged(id: string): Promise<{ added: string[]; removed: string[] } | null> {
    return this.restarts.doorsChanged(id)
  }

  /** Whether the project's other folders (folders.ts) are not the ones `run` was started with (the kit's `foldersChanged`). */
  foldersChanged(run: Run): boolean {
    return this.restarts.foldersChanged(run)
  }

  /** The person saved the project's settings: each running session is told whether its other folders changed (the kit's `settingsSaved`). */
  settingsSaved(projectPath: string): void {
    this.restarts.settingsSaved(projectPath)
  }

  /** End a session to be resumed, on a person's press and never while it is working (the kit's `restartIn`). A sentence when it is not done. */
  restartIn(id: string, why: 'moved' | 'doors' | 'folders' = 'moved'): true | string {
    return this.restarts.restartIn(id, why)
  }

  /** What the program says is running, asked now (the kit's `running`). */
  async running(file?: string | null): Promise<Running> {
    return this.restarts.running(file)
  }

  /** Of what is running, the processes that hold this session and are not this module's own (the kit's `others`). */
  others(running: Running, session: string): { background: Active | null; open: Active | null } {
    return this.restarts.others(running, session)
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
    if (!now || now === (run.switchedTo ?? run.settled) || run.ended) return
    await this.moveTo(run, now, running)
  }

  /** This program keeps the id of a continued chat (headOf is identity).
   * A real-to-real change is a terminal switch, not proof of lineage. Only
   * topOf can establish a parent and hand its record over through follow. */
  private async moveTo(run: Run, said: string, _running?: Running): Promise<void> {
    if (run.ended || !this.program.isId(said)) return
    const before = run.settled
    if (before) {
      if (said === before && !run.switchedTo) return
      // Suspend delivery before resolving the id. Keep the original viewer and lookup keys.
      run.switchVersion = (run.switchVersion ?? 0) + 1
      run.switchedTo = said
      const resolved = said === before ? before : await this.program.settled(run.projectPath, said, 0)
      if (run.ended || run.switchedTo !== said) return
      if (resolved === before) delete run.switchedTo
      else {
        run.told = null
        run.turnEnd = null
      }
      this.changed()
      return
    }
    const now = await this.program.settled(run.projectPath, said, 0)
    if (!now || run.ended || run.settled) return
    learnSession(run.id, now)
    await this.settle(run)
  }

  private async start(projectPath: string, id: string, asked: Extract<Opening, { what: 'session' }>): Promise<Run | Refusal> {
    const launch = (reservedToken?: string) => this.launchSession(projectPath, id, reservedToken, asked)
    if (asked.placeless) return launch()
    const key = placeKey(asked.place)
    const task = Boolean(asked.task)
    const refused = () => ({ code: CLOSED.refused, why: new AttachmentConflict().message })
    return this.launches.start(projectPath, key, asked.session, task, async () => {
      const read = readPlaces(projectPath)
      if (!read.ok) return { code: CLOSED.refused, why: read.error }
      const ids = attachedIds(read.value, key)
      if (!asked.session && ids.length) return refused()
      if (asked.session && ambiguousHome(read.value, asked.session)) return refused()
      if (asked.session && ids.length && !ids.includes(asked.session) && !isDetached(read.value, asked.session)) return refused()
      for (const run of this.runs.values()) {
        if (run.ended || run.what !== 'session' || run.projectPath !== projectPath || run.key !== key || run.placeless) continue
        if (!run.settled) return task || asked.session ? refused() : run
        if (asked.session === run.settled) return run
      }
      if (asked.session) return launch()
      const reservedToken = freshToken()
      const saved = changeAttachment(projectPath, (record) => reserveStart(record, key, id, reservedToken), true)
      if (!saved.ok) return { code: CLOSED.refused, why: saved.error }
      let started = false
      try {
        const run = await launch(reservedToken)
        started = !('code' in run)
        return run
      } finally {
        if (!started) changeAttachment(projectPath, (record) => releaseStart(record, key, id), true)
      }
    }, refused)
  }

  private async launchSession(projectPath: string, id: string, reservedToken: string | undefined, asked: Extract<Opening, { what: 'session' }>): Promise<Run | Refusal> {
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
      token = (settled ? tokenFor(projectPath, settled, freshToken) : reservedToken) ?? freshToken()
      this.issue(token, { projectPath, projectId, place: asked.place, ...(asked.placeless && !settled ? { placeless: true as const } : {}) })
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
      ...(folders.length ? { folders } : {}),
      ...(refused.length ? { leftOut: refused } : {}),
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
      ...(asked.placeless && !settled ? { placeless: true as const } : {}),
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
    if (refused.length) {
      this.log(`opencode: ${settled ?? id} was started without folders on its project's list — ${refused.join(' ')}`)
      run.screen.write(refusedLine(refused))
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
    /* A task started with no place is listed at the root, never filed there by being opened (Jalez/kehikko#827). */
    const placeless = read.ok && isPlaceless(read.value, run.settled) && spaceOf(place).length === 0
    const homeless = read.ok && !homeOf(read.value, run.settled) && !placeless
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
      if (run.token) this.facts.ended(run.token)
      removeKit(run.plugin)
      run.idle?.()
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
    if (run.what !== 'session' || run.switchedTo) return
    if (!run.settled) {
      run.settled = await this.program.settled(run.projectPath, run.id, run.startedAt)
      if (!run.settled) return
      if (run.prepare) this.readOnlyIds.add(run.settled)
      for (const viewer of run.viewers) viewer.say({ exists: true, session: run.settled })
    }
    run.asked += 1
    if (run.title) this.entitle(run.settled, run.title)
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
      if (!written.ok) this.log(`opencode: ${written.error}`)
      run.place = null
      if (run.state) this.markWorking(run.projectPath, run.settled, run.state, !run.joined)
    } else {
      note(run.projectPath, run.settled, { label, lastActive: known?.lastActive })
    }
    /* Asked before the record held it. */
    this.fileQuestions(run)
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
      if (run.key && !run.placeless && !run.settled) changeAttachment(run.projectPath, (record) => releaseStart(record, run.key!, run.id), true)
      this.log(`opencode: session ${run.settled ?? run.id} ended (${exitCode})`)
    }
    for (const viewer of [...run.viewers, ...run.joining.keys()]) viewer.close(code, why)
    run.viewers.clear()
    run.joining.clear()
    run.looking.clear()
    run.screen.dispose()
  }

  /** Put a viewer on a run: the screen as it stands, then everything after (the kit's `attach`). */
  attach(run: Run, viewer: Viewer, cols: number, rows: number, how: 'new' | 'resumed' | 'attached' | 'background' | 'copy' | 'install', watched = true): void {
    this.viewed.attach(run, viewer, cols, rows, how, watched)
  }

  /** The page says whether this viewer has the run on screen (the kit's `look`). */
  look(run: Run, viewer: Viewer, looking: boolean): void {
    this.viewed.look(run, viewer, looking)
  }

  /** How the turns of conversations this module does not run ended (`tellAdopted`), by session: an Inbox line each. */
  private readonly toldAdopted = new Map<string, ActivityRow>()

  /**
   * `tell_finished` from a conversation placed with this module after it started (protocol 2.99.0): it
   * has no token on its door's URL, so it gives its key (`placeToken`), and no run here holds it. Its
   * record is found by the key, and how its turn ended is its own Inbox line, as a run's would be.
   * Null for a key no record of a known project holds.
   */
  tellAdopted(token: string, kind: string, label: string, choices?: string[]): string | null {
    if (!PLACE_TOKEN.test(token) || this.switchedToken(token) || !(TURN_KINDS as readonly string[]).includes(kind)) return null
    const projects = [...new Set([...(placedKeys.has(token) ? [placedKeys.get(token)!] : []), ...this.projects])]
    for (const projectPath of projects) {
      const read = readPlaces(projectPath)
      const hit = read.ok ? byToken(read.value, token) : null
      if (!read.ok || !hit) continue
      return this.tellRecorded(projectPath, read.value, hit, token, kind as TurnKind, label, choices)
    }
    return null
  }

  /**
   * The same, for a key this module finds nowhere and the HOST still knows (`GET /host/place`): after a restart the
   * project may not be known here yet, or the record may not hold the key. The host says which project and
   * conversation it is; only one this module runs, with a record of its own, is told. A record with no key is given it.
   */
  tellVouched(token: string, kind: string, label: string, place: Pick<DoorPlace, 'project' | 'conversation' | 'address'>, choices?: string[]): string | null {
    if (!PLACE_TOKEN.test(token) || this.switchedToken(token) || !(TURN_KINDS as readonly string[]).includes(kind) || (place.address && place.address.module !== ID)) return null
    this.know(place.project)
    const found = this.tellAdopted(token, kind, label, choices)
    if (found !== null) return found
    const id = place.conversation
    const read = readPlaces(place.project)
    if (!id || !read.ok || !Object.hasOwn(read.value.sessions, id)) return null
    tokenFor(place.project, id, () => token)
    return this.tellRecorded(place.project, read.value, { id, home: homeOf(read.value, id) }, token, kind as TurnKind, label, choices)
  }

  /** What is known of a key nothing was told for, for the log: never the key. */
  toldNothing(token: string | null, vouched: 'no' | 'another module’s' | 'this module’s'): void {
    this.log(`opencode: tell_finished was refused — ${token ? 'a key came' : 'no key came'}; ${this.projects.size} project${this.projects.size === 1 ? '' : 's'} searched; no run or record held it; the host knew it: ${vouched}`)
  }

  /** How a recorded conversation's turn ended, as its own Inbox line (`tellAdopted`). */
  private tellRecorded(projectPath: string, places: Places, hit: { id: string; home: string | null }, token: string, kind: TurnKind, label: string, choices?: string[]): string {
    const words = label.replace(/\s+/g, ' ').trim().slice(0, kind === 'needs-decision' ? 1000 : 120)
    const told = { kind, label: words, choices }
    const end = turnEnd({ told, waking: 0 })
    const at = hit.home ? placeAt(places, hit.home) : null
    const place: NonNullable<ActivityRow['place']> = activityPlace(at) ?? {}
    const entry = places.sessions[hit.id]
    const question = turnQuestion(end, { module: ID, session: hit.id })
    /* A decision is its own item (`:decision`), kept in the record through the turns that follow until the
       person answers (`keepDecision`) or explicitly cancels it; how a later turn ended is the other. */
    this.toldAdopted.delete(hit.id)
    if (end.event === DECISION_EVENT) {
      const asked = { ...end, at: this.now(), id: crypto.randomUUID() }
      this.keepDecision(projectPath, hit.id, asked)
      return decisionReply(words, this.decisionStands(projectPath, hit.id, asked.id), this.answerWay(token, projectPath, hit.id))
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
    /* Its finished line once it stops (`activityRows`); said to the host now, or kept until a page of the project passes it on. */
    const stands = listed.includes(row) || listed.some((one) => one.id === hit.id) ? (this.shownIn(projectPath) ? 'now' : 'kept') : 'nowhere'
    return endReply(told.kind, stands)
  }

  /**
   * The session's agent says what it finished (`tell_finished` at this module's door): `event` one
   * of the manifest's, `label` a few words. Believed only from the conversation's own place token,
   * which only its own doors carry — its agent and that agent's subagents. Waits for the turn to
   * end, or for a subagent that was running when it was said to. Null when the token is no running
   * session's.
   */
  tellFinished(token: string, kind: string, label: string, choices?: string[]): string | null {
    if (!PLACE_TOKEN.test(token) || !(TURN_KINDS as readonly string[]).includes(kind)) return null
    const run = [...this.runs.values()].find((one) => one.what === 'session' && !one.ended && one.token === token)
    if (!run || run.switchedTo) return null
    /* A decision's question is shown whole (protocol 2.55.0: up to the item's question limit, said by `readTellFinished`). */
    const words = label.replace(/\s+/g, ' ').trim().slice(0, kind === 'needs-decision' ? 1000 : 120)
    if (run.secret === null) return this.tellUnheard(run, token, kind as TurnKind, words, choices)
    run.told = { event: kind, choices, label: words || (kind === RESEARCH_COMPLETE_EVENT ? run.label || 'Research' : ''), at: this.now() }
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
  private tellUnheard(run: Run, token: string, kind: TurnKind, words: string, choices?: string[]): string {
    const id = run.settled ?? run.id
    if (kind !== DECISION_EVENT) {
      /* Its turn's end is not heard, but it was told (#748): when it stops working, its line is this finished
         one, in these words; a new turn takes it back (`become`). */
      run.turnEnd = turnEnd({ told: { kind, label: words || (kind === RESEARCH_COMPLETE_EVENT ? run.label || 'Research' : '') }, waking: 0 })
      this.changed()
      if (!run.joined && !this.activity(run.projectPath).some((row) => row.id === id)) return endReply(kind, 'nowhere')
      /* Whether a page passes this project's list on to the host now; else it is kept until one does, and the agent is told so. */
      return endReply(kind, this.shownIn(run.projectPath) ? 'now' : 'kept')
    }
    const end = turnEnd({ told: { kind, label: words, choices }, waking: 0 })
    const question = this.askDecision(run, end)
    return decisionReply(words, this.decisionStands(run.projectPath, id, question), this.answerWay(token, run.projectPath, id))
  }

  /** Whether the Inbox can show this particular question. */
  private decisionStands(projectPath: string, id: string, question: string): Standing {
    if (!this.activity(projectPath).some((row) => row.id === decisionItem(id, question))) return 'nowhere'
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

  /** Write that a person had this needs-you conversation on screen (the kit's `keepLooked`). */
  private keepLooked(run: Run): void {
    this.viewed.keepLooked(run)
  }

  /** Whether the record says a person had this conversation on screen while it waited (the kit's `lookedAt`). */
  private lookedAt(projectPath: string, id: string | null): boolean {
    return this.viewed.lookedAt(projectPath, id)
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
    // A late Stop from the original chat cannot restore a switched terminal.
    const prompt = event === 'SessionStart' || event === 'UserPromptSubmit'
    if (run.settled && thread && thread !== (run.switchedTo ?? run.settled) && this.program.isId(thread) &&
        (prompt || (!run.switchedTo && !['SubagentStart', 'SubagentStop', 'Usage', 'Compacted'].includes(event)))) {
      void this.moveTo(run, thread).catch(() => {})
    }
    if (run.switchedTo) return true
    /* Not at `PostToolUse` here: the plugin says that word when a permission is answered too, before the tool runs. */
    if (run.token && (event === 'Stop' || event === 'Interrupt')) this.calls.turnOver(run.token)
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
      const told = run.told && (TURN_KINDS as readonly string[]).includes(run.told.event) ? { kind: run.told.event as TurnKind, label: run.told.label, choices: run.told.choices } : null
      run.turnEnd = turnEnd({ told, waking: null, folder: run.cwd || run.projectPath })
      if (run.turnEnd.event === DECISION_EVENT) this.askDecision(run, run.turnEnd)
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
  /** Since when a conversation has been in `state` (the kit's `entered`). */
  private entered(projectPath: string, id: string | null, state: State | null): number {
    return this.viewed.entered(projectPath, id, state)
  }

  private become(run: Run, state: State | null): void {
    if (run.state === state || run.switchedTo) return
    /* The kit's one live state (`liveState`): a conversation with no turn yet is at an empty prompt and has asked
       nothing; working or finishing is a turn; seen is on screen now, or a question looked at before. Null is a run
       that stopped. */
    const live = state === null ? null : liveState(run.state, { said: state, turned: hadTurn(run), looking: run.looking.size > 0, looked: state === 'needs-you' && this.lookedAt(run.projectPath, run.settled) })
    if (state !== null && !live) {
      this.log(`opencode: ${run.settled ?? run.id} said it is waiting before its first turn — not taken as needing anyone`)
      return
    }
    /* Its turns are not heard: one that goes back to work has left what it was told before (`tellUnheard`). */
    if (state === 'working' && run.secret === null) run.turnEnd = null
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

  /**
   * Protocol 2.179.0: the host is told when a session's place or facts move (`content.changed`, topic `facts`, the
   * kit's `serve/facts-push`), and reads that session once, instead of asking every session each minute. Every change
   * passes `changed`, which offers each live session's token; what the host would be answered (`factsDigest`) decides
   * whether anything moved. At most once a second per session.
   */
  private factsPush: FactsPush | null = null
  /* Made at first use, once the options are there (`host()` reads them). */
  private get facts(): FactsPush {
    return (this.factsPush ??= new FactsPush({
      /* Only to the host that started this module: with none (a test, a server run by hand) nobody is told. */
      tell: (token) => (this.host() === null ? Promise.resolve(false) : askHost('content.changed', { topic: 'facts', token }, { module: ID }).then((asked) => asked.ok, () => false)),
      digest: (token) => this.factsDigest(token),
      /* A host that started again is told every live session at once, not at their next move (the host's news feed). */
      ...(this.host() === null ? {} : { host: { module: ID, live: () => this.liveTokens() } }),
    }))
  }
  /** What was last offered of each conversation no run here holds: it is told again only when that changes. */
  private readonly factsOffered = new Map<string, string>()

  /** What the host would be answered about a run's session, cheaply: its place, whether it works and its folder. Null for no run. */
  private factsDigest(token: string): string | null {
    const run = [...this.runs.values()].find((one) => one.what === 'session' && one.token === token && !one.ended)
    if (!run || run.switchedTo) return null
    const state = this.standing(run).state
    const working = state === 'busy' || state === 'asks' ? true : state === 'idle' || state === 'typing' ? false : null
    return JSON.stringify([run.at ?? null, working, run.cwd ?? null])
  }

  /** The tokens of every live session: the runs here, and the conversations seen running elsewhere, by the places record. */
  private *liveTokens(): Iterable<string> {
    for (const run of this.runs.values()) if (run.what === 'session' && run.token && !run.ended) yield run.token
    for (const one of this.unviewed.values()) {
      const read = readPlaces(one.projectPath)
      const token = read.ok && Object.hasOwn(read.value.sessions, one.session) ? read.value.sessions[one.session]!.token : undefined
      if (token) yield token
    }
  }

  /** Offer every live session's move to the host: the runs here by their token, and the conversations seen elsewhere when theirs changed. */
  private offerMoves(): void {
    /* `changed` may run while the fields are still being set. */
    if (!this.options) return
    for (const run of this.runs.values()) if (run.what === 'session' && run.token && !run.ended) this.facts.moved(run.token)
    for (const one of this.unviewed.values()) {
      const said = JSON.stringify([one.at, one.state])
      if (this.factsOffered.get(one.session) === said) continue
      this.factsOffered.delete(one.session)
      this.factsOffered.set(one.session, said)
      while (this.factsOffered.size > 512) this.factsOffered.delete(this.factsOffered.keys().next().value!)
      const read = readPlaces(one.projectPath)
      const token = read.ok && Object.hasOwn(read.value.sessions, one.session) ? read.value.sessions[one.session]!.token : undefined
      if (token) this.facts.moved(token, true)
    }
  }

  private changed(): void {
    this.offerMoves()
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
    const rows = activityRows(this.runs.values(), project, this.unviewed.values(), [...this.extras.values()].flat().concat([...this.toldAdopted.values()]))
    // A disconnected process can still be working. Its activity belongs to
    // the conversation alone, even when a viewer still holds its old place.
    const records = new Map<string, ReturnType<typeof readPlaces>>()
    return rows.map((row) => {
      if (!row.place) return row
      if (!row.project) return { ...row, place: undefined }
      const read = records.get(row.project) ?? readPlaces(row.project)
      records.set(row.project, read)
      const id = row.session ?? row.id
      const place = read.ok ? placeEntryFor(read.value, id) : null
      return { ...row, place: place ? rowPlace(place) : undefined }
    })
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
    if (row.event === DECISION_EVENT) return false
    const session = row.id.startsWith('cut-off:') || row.id.startsWith('resumed:') ? row.id.slice(8) : row.state === 'attention' && !row.id.includes(':') ? row.id : null
    return session !== null && this.engagedAfter(row.project, session, row.since, false)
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

  /** Follow along: every change of state, and the notices nobody was there for (the kit's `subscribe`). Returns the stop. */
  subscribe(follower: Follower): () => void {
    return this.viewed.subscribe(follower)
  }

  /** Put away the sessions that are done and that nobody is looking at (the kit's `rest`); returns the ones it ended. */
  rest(): Run[] {
    return this.viewed.rest()
  }

  /** A viewer left; an untouched run nobody is watching is let go after the grace (the kit's `detach`). */
  detach(run: Run, viewer: Viewer): void {
    this.viewed.detach(run, viewer)
  }

  resize(run: Run, cols: number, rows: number): void {
    this.viewed.resize(run, cols, rows)
  }

  /** Hand the program what the page's emulator sent (the kit's `type`). */
  type(run: Run, data: string): void {
    this.viewed.type(run, data)
  }

  private resolve(project: string, session: string, edit: (entry: DecisionRecord) => boolean): void {
    const result = markSession(project, session, edit)
    if (!result.ok) return this.log(result.error)
    this.recount(project)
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

  private decisionProject(token: string): string | undefined {
    if (!PLACE_TOKEN.test(token) || this.switchedToken(token)) return
    const known = this.startedOf(token)?.projectPath ?? placedKeys.get(token)
    if (known) return known
    for (const project of this.projects) {
      const read = readPlaces(project)
      if (read.ok && byToken(read.value, token)) return project
    }
  }

  received(token: string, messages: readonly AgentMessage[]): void {
    if (!messages.some(one => one.from.person && one.answerItem)) return
    const project = this.decisionProject(token)
    if (!project) return
    const read = readPlaces(project)
    const hit = read.ok && byToken(read.value, token)
    if (hit) this.resolve(project, hit.id, entry => inboxDecisions(entry, hit.id, messages, this.now()))
  }

  private askDecision(run: Run, end: TurnEnd): string {
    run.decision = { ...end, at: this.now(), id: crypto.randomUUID() }
    if (run.settled) this.keepDecision(run.projectPath, run.settled, run.decision)
    else {
      run.unfiled ??= []
      run.unfiled.push(run.decision)
      this.changed()
    }
    return run.decision.id
  }

  private fileQuestions(run: Run): void {
    if (!run.settled || !run.unfiled) return
    const questions = run.unfiled
    delete run.unfiled
    for (const question of questions) this.keepDecision(run.projectPath, run.settled, question)
  }

  /** Keep a conversation's question in its record (the kit's `keepDecision`). */
  private keepDecision(projectPath: string, id: string, decision: Run['decision']): void {
    this.viewed.keepDecision(projectPath, id, decision)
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
    const run = this.installRun(pty, screen)
    this.runs.set(INSTALL, run)
    this.installs.set(run, { line, output: '' })
    this.log(`opencode: installing, on a press in the page — ${line}`)
    run.screen.write(`$ ${line}\r\n`)
    this.follow(run)
    this.attach(run, viewer, asked.cols, asked.rows, 'install')
    return run
  }

  private installRun(pty: Pty, screen: Screen): Run {
    return {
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
   * A turn of a conversation ended: added to its step's record when it was started for one (the agent kit's `stepRecorder`,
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
    if (run?.switchedTo) return { outcome: 'gone', why: '' }
    const id = run ? run.id : asked
    if (!this.taskIds.has(asked) && !this.taskIds.has(id) && !(run?.settled && this.taskIds.has(run.settled))) return { outcome: 'gone', why: '' }
    if (!run || run.what !== 'session' || run.ended) return { outcome: 'stopped', why: '' }
    this.end(run.id)
    this.log(`opencode: stopped task ${run.settled ?? run.id}, as the host asked`)
    return { outcome: 'stopped', why: '' }
  }

  /** End everything: this process is stopping, and nothing it started may outlive it. */
  endAll(): void {
    this.toolCalls?.stop()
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
  return messageDelivery({ module: 'kehikot.opencode', queues: false, sessions, filter, asker: ask, type: (key, text, messages) => runs.deliver(key, text, messages), resume: (key, text, messages) => runs.resumeFor(key, text, messages), log })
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
    recorder: stepRecorder({ module: ID, hostPlace: placeFromHost, askHost }),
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
 * Attach the socket to an HTTP server's upgrade event: the agent kit's (`serveSockets`), on this module's path,
 * behind its gate, each open socket held by this module's runs.
 */
export function serveSessions(server: Upgradable, port: number, log: (line: string) => void): void {
  const runs = theRuns(log)
  /* Where a session's program reports to: this server, on the port it really bound. */
  runs.port = () => port
  serveSockets(server, port, log, { name: 'opencode', path: SOCKET, gate: fenced, hold: (socket) => hold(socket, runs, log) })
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

    return handleFrame(text, runs, run, viewer)
  }

  const gone = () => {
    clearTimeout(silent)
    /* The viewer leaves. The run stays. */
    if (run) runs.detach(run, viewer)
  }
  return { heard, gone }
}

function handleFrame(text: string, runs: Runs, run: Run, viewer: Viewer) {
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
