import { type PromptNeeds } from 'kehikot-agent-kit/record/context-history'
export { type Started, type Told, type Said, SAID_CHANGES, boardToldOf, readTold, writeTold } from 'kehikot-agent-kit/record/context-history'
import { type DoorsAsked, type HostPlace } from './doorConfig.ts'
import { ID } from './manifest.ts'
import { type Program } from './program.ts'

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

export type ContextNeeds = PromptNeeds<Pick<Program, 'isId' | 'settled'>, DoorsAsked, HostPlace>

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
export { type ContextEvent, EVENTS, type HookAnswer } from 'kehikot-agent-kit/record/context-history'

/** How often, and how far apart, a filing waits for OpenCode's record of a prompt just sent. */
export { FILE_TRIES, FILE_EVERY } from 'kehikot-agent-kit/record/context-history'

/**
 * This module, as the notes name it: it is not listed among the modules around its own session, and
 * its door is where "Research complete" is said. The words themselves are the protocol's
 * (`sessionNotes`), the same for every module that runs agent sessions.
 */
export const SELF = { module: ID, name: 'OpenCode', door: 'kehikko-opencode' } as const
