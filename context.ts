import { deliverContext, promptNotes } from 'kehikot-agent-kit/record/context-history'
import { fileConversation, retryFiling, contextRequest, filedPlace, childContext, type EditFiles, type GuardCache, mainContext, sessionGuards, childNotes, named as namedPlace, whereNow as resolvePlace } from 'kehikot-agent-kit/record/context-place'
import { checkPosting, type Posting, type PostingAsked } from 'kehikot-agent-kit/serve/posting'
import { spaceOf } from 'kehikot-agent-kit/page/place'
import { subSpacesNote } from 'kehikot-agent-kit/serve/sub-spaces'
import { homedir } from 'node:os'
import { checkToolCall, checkoutOf } from 'kehikot-module-protocol/serve'
import { guardSays, toolReading, type PlacedGuard, type WorkQueue } from 'kehikot-module-protocol'
import { placeKey } from './place.ts'
import { folderOf, postingPort } from './posting.ts'
import { BOOT, restartedSince } from './restarted.ts'
import { restartNote, unguardedSaid } from './workQueue.ts'
import { kitSkills, skillsText } from './skills.ts'
import { CLI, GUARDED_TOOLS } from './tools.ts'
import { PLACE_TOKEN, born, byToken, homeOf, isPlaceless, placeAt, projectRoot, readPlaces, readSettings, type NamedPlace, type Places } from './record.ts'
import { type ContextNeeds, FILE_TRIES, FILE_EVERY, type HookAnswer, EVENTS, readTold, SELF, type Started } from './contextHistory.ts'
export { type Started, type ContextNeeds, type ContextEvent, type HookAnswer, type Told, type Said, SELF, readTold, boardToldOf } from './contextHistory.ts'

/** A place filed under a key, with the names the record and the place it was started at know it by. */
function named(key: string, places: Places, started: NamedPlace): NamedPlace | null {
  return namedPlace(key, places, started, placeAt, placeKey)
}

/**
 * File a conversation this module started under the place it was started at, when the record
 * files it nowhere and nobody said otherwise (see "The filing"). True when nothing is left to file:
 * filed now, or a sub-agent's thread whose conversation is filed already.
 */
export async function autoFile(projectPath: string, place: NamedPlace, said: string, token: string, needs: ContextNeeds, placeless = false): Promise<boolean> {
  return fileConversation({
    projectPath, place, said, token, read: readPlaces(projectPath), needs, byToken, placeKey, born, homeOf, isPlaceless,
    settled: () => needs.program.settled(projectPath, said, 0),
    current: () => needs.current?.() !== false,
    placeless: () => placeless, prefix: 'opencode', command: '/kehikot-here',
  })
}

/** File it now, or a moment later while OpenCode writes its record of the prompt just sent. */
async function fileSoon(projectPath: string, place: NamedPlace, session: string, token: string, needs: ContextNeeds, left = FILE_TRIES, placeless = false): Promise<void> {
  if (needs.current?.() === false || await autoFile(projectPath, place, session, token, needs, placeless)) return
  retryFiling(readPlaces(projectPath), session, left, needs, homeOf,
    () => fileSoon(projectPath, place, session, token, needs, left - 1, placeless), FILE_EVERY)
}

/**
 * Answer one hook: file the conversation where it was started if it belongs nowhere yet, and say
 * what it is to be told — everything at a start, what changed at a prompt, or nothing (null).
 */
export async function context(asked: { event: string; session: string; token: string | null }, needs: ContextNeeds): Promise<HookAnswer | null> {
  const request = contextRequest(asked, EVENTS, needs, PLACE_TOKEN, projectRoot)
  if (!request) return null
  const { event, session, token } = request
  if (request.child) return subagentContext(session, token, needs)
  const { started, projectPath } = request

  /* A prompt was sent: the conversation exists, or is about to. A start of one the record holds already (resumed, woken) is filed at once. */
  if (event === 'UserPromptSubmit') await fileSoon(projectPath, started.place, session, token, needs, FILE_TRIES, started.placeless === true)
  else if (event !== 'PostToolUse') await autoFile(projectPath, started.place, session, token, needs, started.placeless === true)

  const { place, key, kehikko, answer, hostDoor } = await mainContext(projectPath, started.projectId, token, needs, currentPlace(projectPath, session, started), placeKey)
  /* The guards of the modules placed there (protocol 2.61.0), for the shell tool: asked anyway, kept fresh at every prompt. */
  if (answer) needs.keepGuards?.(token, answer.guards ?? [])
  /* What the host had for it is handed now; between tool calls it waits for a knock or the minute again. */
  if (answer) needs.between?.told(token)

  if (needs.current?.() === false) return null
  const { file, told, listed, notes, restarted } = promptNotes({
    projectPath, session, token, needs, SELF, place, key, kehikko, answer, hostDoor, readSettings, event,
    kitSkills, restartedSince, boot: BOOT, held: (listed) => listed.map((one) => one.name),
  })
  const note = event === 'UserPromptSubmit' && restarted ? restartNote((await needs.workQueue?.().catch(() => null)) ?? null, RECONNECT) : null
  let text = notes.text
  if (text === null) return note ? { hookSpecificOutput: { hookEventName: event, additionalContext: note } } : null
  /* Sub-space-driven work (Jalez/kehikko#579): a start names the space's sub-spaces by path and where work that belongs to one goes, the same line in every agent module (`kehikot-agent-kit/serve/sub-spaces`). */
  if (notes.kind === 'start' && place) {
    const subSpaces = subSpacesNote((await needs.spacesTree?.(projectPath).catch(() => null)) ?? null, spaceOf(place), hostDoor)
    if (subSpaces) text = `${text}\n${subSpaces}`
  }
  return deliverContext({
    event, notes, file, told, text, note,
    catalog: () => listed ? skillsText(listed) : null,
    current: () => needs.current?.() !== false,
  })
}

function currentPlace(projectPath: string, session: string, started: Started) {
  /* Where it belongs now: the record's say, else where it was started (it is filed there at its first prompt). */
  const read = readPlaces(projectPath)
  const places = read.ok ? read.value : null
  return filedPlace(places, session, started.place, homeOf, named)
}

/**
 * How the person brings back the MCP servers OpenCode dropped, said in the note after a restart.
 * OpenCode does not connect a failed or closed remote server again by itself (v1.19.5); `/mcps` lists
 * them, and space on one toggles it — a failed one is connected again ("retry" in 2.x).
 */
export const RECONNECT = 'The person can bring the tools back by typing /mcps and pressing space on each of them shown as failed (twice — off and on — on one still shown as connected).'

/* ------------------------------------------------------------------------ *
 * Subagents and guards (protocol 2.61.0)
 * ------------------------------------------------------------------------ */

/**
 * What a subagent the session starts is told, at its first prompt (the plugin's `chat.message` for a
 * child session, asked with the TOP-LEVEL conversation's id): the protocol's `subagentNotes` — the
 * place, what each module on the kehikko says to agents, the guards there and the kehikko's skills. A
 * subagent starts with only its brief, so without this a module's line never reaches it. Asked of
 * the host WITHOUT messages: those are the session's, and a subagent's notes never count them
 * delivered. Nothing is kept of what was said.
 */
async function subagentContext(session: string, token: string, needs: ContextNeeds): Promise<HookAnswer | null> {
  const where = resolvePlace(session, token, needs, projectRoot, currentPlace)
  if (!where) return null
  const { projectPath, place, kehikko } = where
  const answer = await childContext(needs, token, where)
  if (answer) needs.keepGuards?.(token, answer.guards ?? [])
  const unread = Boolean(place.kehikko && !kehikko)
  const kit = needs.kitOf?.(token) ?? null
  const listed = kit ? kitSkills(kit) : null
  const text = childNotes(projectPath, place, Boolean(unread), answer, SELF,
    () => listed ? listed.map((one) => one.name) : null, () => readTold(needs.toldFile(token)))
  return text ? { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: text } } : null
}

/** How long the guards kept for a session are used before the host is asked again. */
export const GUARDS_FRESH_MS = 30_000

/**
 * What the plugin does with one tool call: run the shell command `command` in its place, written into
 * the args' `field` (it sets them in `tool.execute.before`, so OpenCode's permission rules judge the
 * command that will run, as they would any other), or refuse it (it throws, which OpenCode turns into
 * the tool's error). `says` is the protocol's words for the agent (`guardSays`).
 */
export type GuardAnswer = { action: 'rewrite'; command: string; field: string; says: string } | { action: 'deny'; says: string }

/* In `tools.ts` (no import cycle with `skills.ts`), said here too for the files that import them from here. */
export { CLI, GUARDED_TOOLS }

/** What the answer reads of this computer: the home folder for `~/` patterns, and which kind of git checkout a file is in (`checkoutOf`). */
export type { EditFiles } from 'kehikot-agent-kit/record/context-place'

export const EDIT_FILES: EditFiles = {
  home: homedir(), // kehikot-storage: allow read-only: the home folder an edit guard's ~/ patterns name
  checkoutOf: (path) => checkoutOf(path),
}

/**
 * The call the plugin posted: `{ tool, args, cwd }` (protocol 2.80.0), or `{ command }` from a plugin
 * copied before it (or a bare string), a shell command. Null for anything else.
 */
export function postedCall(body: unknown): { tool: string; args: Record<string, unknown>; cwd: string | null } | null {
  if (typeof body === 'string') return { tool: 'bash', args: { command: body }, cwd: null }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const said = body as { tool?: unknown; args?: unknown; cwd?: unknown; command?: unknown }
  if (typeof said.tool === 'string') {
    if (!said.args || typeof said.args !== 'object' || Array.isArray(said.args)) return null
    return { tool: said.tool, args: said.args as Record<string, unknown>, cwd: typeof said.cwd === 'string' ? said.cwd : null }
  }
  return typeof said.command === 'string' ? { tool: 'bash', args: { command: said.command }, cwd: null } : null
}

/**
 * THE ANSWER to one tool call under the session's guards: pure but for what `files` reads. Every call
 * goes through the protocol's one check (`checkToolCall`, protocol 2.80.0), which applies every guard
 * kind the placed modules declare to whichever of OpenCode's tools it holds (`CLI_TOOLS.opencode`): a
 * shell guard to `bash`, an edit guard to the file `edit`, `write` or `multiedit` writes and to every
 * file a `patch` touches (a relative path read against the session's folder, `cwd`). Null: run it as
 * written — a tool no guard holds, no guard, or `direct` (KEHIKOT_DIRECT in the session's environment).
 * A rewritten command is handed off (`handedOff`).
 */
export function guardAnswer(body: unknown, guards: readonly PlacedGuard[], direct = false, token: string | null = null, files: EditFiles = EDIT_FILES): GuardAnswer | null {
  const call = postedCall(body)
  if (!call) return null
  const decision = checkToolCall({ cli: CLI, tool: call.tool, input: call.args, cwd: call.cwd }, guards, { home: files.home, checkoutOf: files.checkoutOf, env: direct ? { KEHIKOT_DIRECT: '1' } : {} })
  if (decision.action === 'pass') return null
  if (decision.action === 'deny') return { action: 'deny', says: guardSays(decision) }
  return { action: 'rewrite', command: handedOff(decision.command, token), field: decision.field, says: `${guardSays(decision)} ${HANDED_OFF}` }
}

/**
 * The command a guard rewrote, as it runs here. OpenCode's bash tool waits for its command to exit, and kills it at its timeout (two minutes unless the
 * agent asked for more), which would cancel a run still waiting in line; and a guard's command may wait its turn for
 * many minutes — a work queue's guarded run waits in line. So it is asked to hand the work off and return
 * at once (`KEHIKOT_DETACH=1`), and the module that took it tells this session when it ends, by the
 * session's place token (`KEHIKOT_PLACE`, as a session hands its token to every door it calls). A
 * command that heeds neither runs as before.
 */
export function handedOff(command: string, token: string | null): string {
  return `KEHIKOT_DETACH=1 ${token && PLACE_TOKEN.test(token) ? `KEHIKOT_PLACE=${token} ` : ''}${command}`
}

/** What the agent is told beside a handed-off command. */
export const HANDED_OFF = "Queued work returns at once with its run's id; you'll be notified here when it finishes."

/**
 * What the session's plugin tells the agent before the output of a command that ran unguarded because
 * Kehikot did not answer: one line, kept beside the session's token (`kehikot/unguarded`) and rewritten
 * when the work queue the host names changes, so its words are that queue's own. Without the file the
 * plugin says only that the guards were not asked.
 */
export function unguardedHook(queue: WorkQueue | null): string {
  return unguardedSaid(queue)
}

/** A command that may post was checked and runs as written. The session's hook lets such a command run on nothing less: not on an empty answer, not on none. */
export const CLEAR = { clear: true } as const

export interface GuardNeeds extends Pick<ContextNeeds, 'program' | 'startedOf' | 'host'>, GuardCache {
  /** Whether a command posts a text that names another project of the person's (the kit's `checkPosting`). */
  posting?(command: string, cwd: string | null, vars: PostingAsked['vars']): Promise<Posting>
}

/**
 * The plugin's `tool.execute.before` for a tool the protocol's table holds (`POST /api/guard`): what
 * becomes of one call, the session's own or a subagent's, under the guards of the modules placed on its kehikko.
 * The guards kept from the last ask of the host are used while fresh (`GUARDS_FRESH_MS`), else the
 * host is asked again, without messages. Any doubt — no place, no host, a token this module did not
 * give out — is null: the command runs as written.
 *
 * First, and whatever the guards and `direct` say: a command that posts (`gh`, `git push`) is held to the kit's
 * `checkPosting`. Refused when its text names another project of the person's or cannot be read; unknown while the
 * host does not answer.
 */
export async function guard(asked: { session: string; token: string | null; call: unknown; direct?: boolean; posting?: PostingAsked }, needs: GuardNeeds): Promise<GuardAnswer | typeof CLEAR | null | typeof UNKNOWN> {
  const { session, token } = asked
  if (!needs.program.isId(session) || !token || !PLACE_TOKEN.test(token)) return null
  const posted = postedCall(asked.call)
  const reading = toolReading(CLI, posted?.tool)
  if (!posted || !reading) return null
  const { args } = posted
  const command = reading.kind === 'shell' ? args[reading.command] : undefined
  if (typeof command === 'string') {
    const posting = await (needs.posting ?? ((text, folder, vars) => checkPosting(text, folder, postingPort(vars))))(command, folderOf(args, posted.cwd), asked.posting?.vars)
    if (posting.action === 'refuse') return { action: 'deny', says: posting.why }
    if (posting.action === 'unknown') return UNKNOWN
  }
  const guards = await sessionGuards(token, needs, GUARDS_FRESH_MS, () => resolvePlace(session, token, needs, projectRoot, currentPlace))
  if (!guards) return UNKNOWN
  return guardAnswer(asked.call, guards, Boolean(asked.direct), token) ?? (asked.posting?.sure && typeof command === 'string' ? CLEAR : null)
}

/** What `guard` answers when the session's guards cannot be known now: `/api/guard` says 503, and the plugin asks again while Kehikot restarts. */
export const UNKNOWN = 'unknown' as const
