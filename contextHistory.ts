import { type SpaceNode, NOTICE_LIMITS, type BoardTold, type NotesTold, type PlacedGuard, type WorkQueue } from 'kehikot-module-protocol'
import { type BetweenTools } from 'kehikot-agent-kit/serve/between-tools'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { type DoorsAsked, type HostPlace } from './doorConfig.ts'
import { ID } from './manifest.ts'
import { type Program } from './program.ts'
import { type NamedPlace } from './record.ts'

/**
 * What a session this module started is told of where it is, without anybody typing anything:
 * its place, and the modules on its kehikko. And the session filed under that place, as
 * `/kehikot-here` would file it.
 *
 * ## How it is told
 *
 * A session started here is given a plugin for that one process (`plugin/opencode/kehikot.js`, in
 * its `OPENCODE_CONFIG_DIR`, skills.ts). At each prompt of a top-level conversation OpenCode runs
 * the plugin's `chat.message` hook, which posts the conversation's id and its place token to
 * `POST /api/context` — as `SessionStart` at the first prompt this process sees (and the first after
 * a compaction), then as `UserPromptSubmit` — and adds what comes back to the prompt as a synthetic
 * text part: the model reads it, the person's TUI does not show it as typed. Sessions started
 * outside Kehikot do not have the plugin, so none of this reaches them.
 *
 *  - **At every start** — a new conversation, one resumed or woken, one cleared or compacted —
 *    the whole of it: the place, one line per module on the kehikko, with its MCP server's
 *    name in this session and its skills, and the skills installed for it, as `$name` entries (`skillsText`).
 *  - **At a prompt**, only what changed since the session was last told: modules put on the
 *    kehikko or taken off it, or the conversation moved to another place by the person. Nothing
 *    when nothing changed. What it was told is kept beside its doors (`toldFile`), so a restart of
 *    this module does not tell it twice.
 *
 * The modules are the host's to say (`modules` in its answer to `POST /host/place`, asked again
 * with the session's own token each time). A host too old to list them, or one that does not
 * answer, gets the place said and the modules left to `read_canvas`. What a module calls itself
 * and its one line are its own words: quoted, one line each, and said to be text.
 *
 * ## The filing
 *
 * A conversation this module started is filed under the place it was started at as soon as it is
 * a conversation — OpenCode holds a record of it — exactly as `/kehikot-here` files one: it
 * belongs there, and is that kehikko's own when the kehikko had none (`born`). `settle` in
 * live.ts does this while this process holds the run; the hook does it whatever happened to the
 * run in between (this module restarted, the view closed, the conversation cleared into a new
 * one). Never for a conversation the record already files somewhere — it stays where the person
 * put it — nor one a person took off its place (`detached`) or said is not a Kehikot one
 * (`ignored`).
 */

/** Where a token's conversation was started, as this module gave it out. */
export interface Started {
  projectPath: string
  projectId: string | null
  place: NamedPlace
  /** A task started with no place (Jalez/kehikko#827): filed as listed there, with no home and not as its own. */
  placeless?: true
}

export interface ContextNeeds {
  /** A pending hook loses authority when its terminal switches chats. */
  current?(): boolean
  program: Pick<Program, 'isId' | 'settled'>
  /** Where the conversation behind a token was started: from the runs, what was issued, or its kept folder. Null for a token this module did not give out. */
  startedOf(token: string): Started | null
  /** The host's answer for this token now (`hostPlace`): its doors and the modules on its kehikko. */
  host(asked: DoorsAsked): Promise<HostPlace | null>
  /** The names of the doors the conversation was started with, when known. */
  doorsOf(token: string): string[] | null
  /** Where what the conversation was last told is kept. */
  toldFile(token: string): string
  /** The record changed under this project: what `/kehikot-here` calls after it files one. */
  told(projectPath: string, assigned?: { key: string; session: string }): void
  log(line: string): void
  /**
   * The project's tree of spaces (`spaces.tree`, `spaces:read`), for the line a start is told about sub-space-driven
   * work (`kehikot-agent-kit/serve/sub-spaces`): the space's sub-spaces by path. Absent or null: no line.
   */
  spacesTree?(projectPath: string): Promise<readonly SpaceNode[] | null>
  /** The session's own folder, which holds the skills it was given (skills.ts), while it runs. */
  kitOf?(token: string): string | null
  /** Run something a moment later: the filing is tried again while OpenCode writes its record. Absent: not again. */
  later?(run: () => void, ms: number): void
  /** Keep the guards the host handed for a token's session (protocol 2.61.0), for its shell commands (`guard`). Absent: not kept. */
  keepGuards?(token: string, guards: PlacedGuard[]): void
  /** The guards last kept for a token's session, for its guard hook when the host does not answer yet. */
  keptGuards?(token: string): { at: number; guards: PlacedGuard[] } | null
  /** The work queue the host names (`services.find`, protocol 2.81.0), for the note after a restart. Absent or null: none, and no queue is mentioned. */
  workQueue?(): Promise<WorkQueue | null>
  /** This process's start (`BOOT`), for the marker that says a session outlived a restart; a test passes its own. */
  boot?: string
  /** When a session asks again between its tool calls (`kehikot-agent-kit/serve/between-tools`). Absent: at every one. */
  between?: BetweenTools
}

/**
 * `SubagentStart` is not an OpenCode event: it is what the plugin asks at the first prompt of a child
 * session (the task tool's), whose `chat.message` OpenCode runs like any other (protocol 2.61.0).
 */
/**
 * `PostToolUse` (Jalez/kehikko#558): after each tool call of a turn (the plugin's `tool.execute.after`) the session is
 * told what it would be told at a prompt, appended to the tool's output — OpenCode has no hook that adds context
 * between tool calls, and the output is what the model reads next. The host is asked only when it knocked for the
 * project since the session was last told, or once a minute (the agent kit's `betweenTools`).
 */
export type ContextEvent = 'SessionStart' | 'UserPromptSubmit' | 'SubagentStart' | 'PostToolUse'
export const EVENTS: readonly ContextEvent[] = ['SessionStart', 'UserPromptSubmit', 'SubagentStart', 'PostToolUse']

/** What a hook prints for OpenCode to add to the model's context. */
export interface HookAnswer {
  hookSpecificOutput: { hookEventName: ContextEvent; additionalContext: string }
}

/**
 * What a conversation was last told (the protocol's `NotesTold`: its place by key, the modules on it
 * and the installed ones absent from it), and the words themselves: the last full notes and what
 * was added at prompts since, which the page shows the person ("What this conversation was told").
 */
export interface Told extends NotesTold {
  said?: Said
}

/** The words a conversation was told: the last full notes, and each change told at a prompt after them. */
export interface Said {
  start: { at: number; text: string }
  changes: { at: number; text: string }[]
}

/** How many changes after the last full notes are kept to show. */
export const SAID_CHANGES = 20

/** How often, and how far apart, a filing waits for OpenCode's record of a prompt just sent. */
export const FILE_TRIES = 10
export const FILE_EVERY = 500

/**
 * This module, as the notes name it: it is not listed among the modules around its own session, and
 * its door is where "Research complete" is said. The words themselves are the protocol's
 * (`sessionNotes`), the same for every module that runs agent sessions.
 */
export const SELF = { module: ID, name: 'OpenCode', door: 'kehikko-opencode' } as const

export function readTold(file: string): Told | null {
  try {
    const said = JSON.parse(readFileSync(file, 'utf8')) as { key?: unknown; version?: unknown; modules?: unknown; absent?: unknown; names?: unknown; said?: unknown; kehikkoSkills?: unknown; lines?: unknown; act?: unknown; versions?: unknown; host?: unknown; board?: unknown }
    const ids = (list: unknown): string[] | null => (Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : null)
    const names = said.names && typeof said.names === 'object' && !Array.isArray(said.names) ? Object.fromEntries(Object.entries(said.names).filter((pair): pair is [string, string] => typeof pair[1] === 'string')) : undefined
    return {
      key: typeof said.key === 'string' ? said.key : null,
      /* A record kept before the notes had a version has none: the protocol reads that as the old wording, so the full new notes are said once. */
      ...(typeof said.version === 'number' && Number.isFinite(said.version) ? { version: said.version } : {}),
      modules: ids(said.modules),
      ...(said.absent !== undefined ? { absent: ids(said.absent) } : {}),
      ...(names ? { names } : {}),
      ...(marks(said.kehikkoSkills) ? { kehikkoSkills: marks(said.kehikkoSkills)! } : {}),
      /* What each module said to agents, and the versions told (protocol 2.50.0, 2.62.0): kept, or a reworded line or an update is never told. */
      ...(marks(said.lines) ? { lines: marks(said.lines)! } : {}),
      ...(typeof said.act === 'boolean' ? { act: said.act } : {}),
      ...(marks(said.versions) ? { versions: marks(said.versions)! } : {}),
      ...(typeof said.host === 'string' ? { host: said.host } : {}),
      /* What it was told of the notice board (protocol 2.114.0): kept, or the whole board is said again at every prompt. */
      ...(boardToldOf(said.board) ? { board: boardToldOf(said.board)! } : {}),
      ...(saidOf(said.said) ? { said: saidOf(said.said)! } : {}),
    }
  } catch {
    return null
  }
}

/** The kehikko's skills a conversation was told of, by name with each text's mark (protocol 2.53.0); null when none were kept. */
function marks(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return Object.fromEntries(Object.entries(raw).filter((pair): pair is [string, string] => typeof pair[1] === 'string').slice(0, 64))
}

/** What a conversation was told of the notice board (the protocol's `BoardTold`): each notice's `rev` by id, the overlaps, the notices it was warned of. Null when none was kept. */
export function boardToldOf(raw: unknown): BoardTold | null {
  const it = raw as { notices?: unknown; overlaps?: unknown; warned?: unknown } | null
  if (!it || typeof it !== 'object' || !it.notices || typeof it.notices !== 'object' || Array.isArray(it.notices)) return null
  return {
    notices: Object.fromEntries(Object.entries(it.notices).filter((pair): pair is [string, number] => Number.isInteger(pair[1]))),
    overlaps: Array.isArray(it.overlaps) ? it.overlaps.filter((one): one is string => typeof one === 'string') : [],
    warned: Array.isArray(it.warned) ? it.warned.filter((one): one is number => Number.isInteger(one) && one >= 1).slice(-NOTICE_LIMITS.WARNED) : [],
  }
}

const text = (one: unknown): { at: number; text: string } | null => {
  const it = one as { at?: unknown; text?: unknown } | null
  return it && typeof it.at === 'number' && typeof it.text === 'string' ? { at: it.at, text: it.text } : null
}

function saidOf(raw: unknown): Said | null {
  const it = raw as { start?: unknown; changes?: unknown } | null
  const start = it ? text(it.start) : null
  if (!start) return null
  return { start, changes: Array.isArray(it!.changes) ? it!.changes.flatMap((one) => text(one) ?? []).slice(-SAID_CHANGES) : [] }
}

export function writeTold(file: string, told: Told): void {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    chmodSync(dirname(file), 0o700)
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify(told), { mode: 0o600 })
    renameSync(temporary, file)
  } catch {
    /* Not kept: the next prompt says it again, which is the most that costs. */
  }
}
