import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { NOTES_MESSAGES_MOST, agentMessageSchema, agentChangesSchema, hostChangesSchema, type HostChanges, type AgentMessage, LIMITS, everywhereSkillSchema, type EverywhereSkill, kehikkoSkillsSchema, type KehikkoSkill, placedGuardsSchema, type PlacedGuard, oneLine, type AbsentModule, type SessionModule, noticeBoardSchema, type NoticeBoard } from 'kehikot-module-protocol'
import { LAUNCH_SECRET_ENV, askedHosts, launchHeaders, launchKeyOf, loopbackOrigin, doorUrl, stableDoors, startingHost } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'
import { PLACE_TOKEN } from './record.ts'

/**
 * A session's Kehikot doors, each carrying its place (protocol 2.4.0).
 *
 * When this module starts or resumes a conversation it asks the host for the
 * doors the session should have — the host's own and those of the modules on
 * the place's kehikko — with the conversation's token on every URL
 * (`?kehikot-place=<token>`), and hands them to OpenCode for that one
 * process in the `mcp` table of the session's own configuration folder (`mcpOf`, skills.ts). Every door the session calls then knows
 * which conversation is calling, and answers from this module's record of it
 * (`/api/kehikot/place`), whatever the person has switched the screen to.
 *
 * ## The names
 *
 * Each door goes under the name the person's agent config ALREADY uses for it
 * (the host reads that), so the session's entry replaces theirs by name — no
 * second copy of the same tools — and the person's other servers are kept. A door the person never connected is
 * added under the name the container's plug would give it.
 */

export interface SessionDoor {
  module: string
  name: string
  url: string
  transport: 'http' | 'sse'
}

/** The name this module's own door goes under in a session's config when the host did not hand it (`withOwnDoor`): the one the notes name. */
export const OWN_DOOR = 'kehikko-opencode'

/**
 * A session's doors with this module's own among them, carrying the session's token
 * (Jalez/kehikko-claude#80). The notes tell a session to end its turns, and to message, on this
 * module's door. When the host handed no doors (none answered at the start) or left this module's
 * out, the session connected the person's own entry for it instead, which carries no token and so
 * lists no message tools, while its hook (which does carry the token) said it could message. So this
 * module adds its own door, at the starting host's stable address, when the host's list has none of this module's; the
 * host's own is kept when it handed one (it may be on the module's stable address). Null port or a
 * token that is not one: the doors as they were.
 */
export function withOwnDoor(doors: readonly SessionDoor[] | null, host: string | null, token: string): SessionDoor[] | null {
  if (doors?.some((door) => door.module === ID)) return [...doors]
  if (!host || !loopbackOrigin(host) || !PLACE_TOKEN.test(token)) return doors ? [...doors] : null
  /* On the stable address of the host that started this module (protocol 2.95.0): never this module's own port, which a restart onto a taken one moves. */
  const own: SessionDoor = { module: ID, name: OWN_DOOR, url: doorUrl(host, ID, token), transport: 'http' }
  return [...(doors ?? []).filter((door) => door.name !== OWN_DOOR), own]
}

/**
 * The doors a session is given: every one on the stable address of the host that started this
 * module (`stableDoors`, protocol 2.95.0), whatever address it was handed with — another host's, a
 * module's own port — and the ones that name no module dropped. No starting host: as handed.
 */
export function onStartingHost(doors: readonly SessionDoor[], host: string | null, token: string): SessionDoor[] {
  return host ? stableDoors(doors, host, token) : [...doors]
}


/** A token for a conversation: 32 random bytes, URL-safe. */
export const freshToken = (): string => randomBytes(32).toString('base64url')

/** The hosts a session's place is asked of: the host that started this module alone, when it said so (`askedHosts`, protocol 2.95.0). */
export function hostOrigins(env: Record<string, string | undefined> = process.env): string[] {
  return askedHosts(env)
}

/** What the host is asked: this module issued `token` for a conversation in a project, on a kehikko. */
export interface DoorsAsked {
  projectPath: string
  projectId: string | null
  token: string
  /** The kehikko's key, or null. */
  kehikko: string | null
  /**
   * Whether the session's unread messages are asked for, and so counted delivered (protocol 2.41.0).
   * Only the ask that hands them to the session says true (context.ts). Absent: false — an ask for its doors, its
   * guards or its skills throws the rest of the answer away, and messages counted delivered there were never seen.
   */
  messages?: boolean
  /**
   * Whether the project's notice board is asked for (protocol 2.114.0). True only for an ask whose
   * answer is said: the session's notes at a start and a prompt, and a subagent's. A board handed
   * counts what the session's work met (`met`) as said, so an ask that says nothing (a spawn, a guard
   * lookup) never asks for it. Absent: not asked.
   */
  notices?: boolean
}

/**
 * One container on a session's kehikko, as the host lists it beside the doors (`modules` in the
 * answer to `POST /host/place`, the protocol's `SessionModule`): its module, name, one line, what it
 * says to agents (`says`, protocol 2.36.0), the name of its door in the session's config (null for
 * none) and the skills it offers there. The words are the module's: text to read.
 */
export type ModuleOn = SessionModule

/**
 * What the host answers for a session's place: its doors, the modules on its kehikko, and the
 * installed ones absent from it that say something there (protocol 2.36.0) — each null from a host
 * too old to say.
 */
export interface HostPlace {
  doors: SessionDoor[]
  modules: ModuleOn[] | null
  absent: AbsentModule[] | null
  /**
   * The skills the host keeps for every conversation (protocol 2.23.0), for this module to give
   * its sessions (their own `skills/`). Null from a host too old to say, or a list that did not parse.
   */
  everywhere: EverywhereSkill[] | null
  /**
   * The session's unread messages from other agent sessions (protocol 2.41.0), handed for its notes and
   * now counted delivered; null from a host that keeps none — then the door offers no message tools.
   */
  messages: AgentMessage[] | null
  /** How many more unread wait; handed at the next ask. */
  messagesMore: number
  /**
   * The skills the person wrote for the session's kehikko (protocol 2.53.0), each with its SKILL.md:
   * written into the session's own `skills/` at its start (`sessionKit`), said in its notes. Null or
   * absent from a host too old to say, or a place with no kehikko.
   */
  kehikkoSkills?: KehikkoSkill[] | null
  /**
   * The guards of the modules placed on the session's kehikko (protocol 2.61.0): what its shell
   * commands, and its subagents', are held to (the plugin's `tool.execute.before`, `guard` in
   * context.ts). Null from a host too old to say.
   */
  guards?: PlacedGuard[] | null
  /**
   * Kehikot's own changes for agents (protocol 2.62.0): said once to a session started before an
   * update, with each module's (`version`, `changes` on `modules`). Null from a host too old to say.
   */
  host?: HostChanges | null
  /**
   * The project's notice board for this session (protocol 2.114.0), when it was asked for
   * (`DoorsAsked.notices`): said in its notes as quoted text, and nothing here acts on one. Null when
   * the host handed none (an older one, or the person turned it off).
   */
  notices?: NoticeBoard | null
}

/**
 * The launch key this module's sessions carry (docs/launch-secret.md in the host): the one Kehikot started it with, else the one the host it answers to keeps for its port (protocol 2.178.0, `launchKeyOf`). Null from a host that keeps none: then nothing changes.
 */
export function launchKey(env: Record<string, string | undefined> = process.env): string | null {
  return launchKeyOf(askedHosts(env)[0], env)
}

/**
 * Ask the host for a session's doors and the modules on its kehikko (`POST /host/place`). Null
 * when no host answers or it refuses. Asked again with the same token, it is the kehikko as it is
 * now: what `context.ts` tells a running session changed.
 */
export async function hostPlace(asked: DoorsAsked, options: { env?: Record<string, string | undefined>; fetch?: typeof fetch; timeoutMs?: number } = {}): Promise<HostPlace | null> {
  if (!PLACE_TOKEN.test(asked.token)) return null
  for (const origin of hostOrigins(options.env)) {
    const control = new AbortController()
    const timer = setTimeout(() => control.abort(), options.timeoutMs ?? 1500)
    try {
      const response = await (options.fetch ?? fetch)(`${origin}/host/place`, {
        method: 'POST',
        /* A program's write to the host: it carries the launch key (protocol 2.148.0), none from an older host. */
        headers: { 'content-type': 'application/json', ...launchHeaders(launchKey(options.env ?? process.env)) },
        body: JSON.stringify({ module: ID, token: asked.token, project: asked.projectPath, projectId: asked.projectId, kehikko: asked.kehikko, messages: asked.messages === true, ...(asked.notices ? { notices: true } : {}) }),
        signal: control.signal,
      })
      if (!response.ok) continue
      const said = (await response.json()) as { ok?: unknown; token?: unknown; doors?: unknown; modules?: unknown; absent?: unknown; everywhere?: unknown; messages?: unknown; messagesMore?: unknown; kehikkoSkills?: unknown; guards?: unknown; host?: unknown; notices?: unknown }
      if (said.ok !== true || said.token !== asked.token || !Array.isArray(said.doors)) continue
      const everywhere = everywhereSkillSchema.array().max(LIMITS.EVERYWHERE_SKILLS).safeParse(said.everywhere)
      return {
        /* On the starting host's stable address, whatever this host handed (protocol 2.95.0). */
        doors: onStartingHost(said.doors.filter(isDoor).slice(0, 64), startingHost(options.env ?? process.env) ?? origin, asked.token),
        modules: Array.isArray(said.modules) ? said.modules.flatMap(moduleOn).slice(0, 64) : null,
        absent: Array.isArray(said.absent) ? said.absent.flatMap(absentOne).slice(0, 32) : null,
        messages: Array.isArray(said.messages) ? said.messages.flatMap((one) => { const read = agentMessageSchema.safeParse(one); return read.success ? [read.data] : [] }).slice(0, NOTES_MESSAGES_MOST) : null,
        messagesMore: typeof said.messagesMore === 'number' && Number.isInteger(said.messagesMore) && said.messagesMore > 0 ? said.messagesMore : 0,
        everywhere: everywhere.success ? everywhere.data : null,
        kehikkoSkills: kehikkoSkillsOf(said.kehikkoSkills),
        guards: said.guards === undefined ? null : placedGuardsSchema.parse(said.guards),
        host: hostChangesOf(said.host),
        notices: noticeBoardSchema.safeParse(said.notices).data ?? null,
      }
    } catch {
      /* Not this origin. */
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

/** The kehikko's own skills in a host's answer (protocol 2.53.0): each that parses, or null when the host did not say. */
export function kehikkoSkillsOf(raw: unknown): KehikkoSkill[] | null {
  if (raw === undefined) return null
  const read = kehikkoSkillsSchema.safeParse(raw)
  return read.success ? read.data : null
}

/** Kehikot's own changes for agents in a host's answer (protocol 2.62.0), or null when it did not say or they do not parse. */
export function hostChangesOf(raw: unknown): HostChanges | null {
  if (raw === undefined) return null
  const read = hostChangesSchema.safeParse(raw)
  return read.success ? read.data : null
}

/** A listed module's version and its releases' lines for agents (protocol 2.62.0), when the host said them. */
function changesOf(one: Record<string, unknown>): Pick<ModuleOn, 'version' | 'changes'> {
  const version = typeof one.version === 'string' && /^\d+\.\d+\.\d+$/.test(one.version) ? one.version : null
  if (!version) return {}
  const changes = agentChangesSchema.safeParse(one.changes ?? [])
  return { version, changes: changes.success ? changes.data : [] }
}

/** Ask the host for a session's doors (`POST /host/place`). Null when no host answers or it refuses: the session then starts exactly as it did before. */
export async function hostDoors(asked: DoorsAsked, options: { env?: Record<string, string | undefined>; fetch?: typeof fetch; timeoutMs?: number } = {}): Promise<SessionDoor[] | null> {
  return (await hostPlace(asked, options))?.doors ?? null
}

const MODULE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/

/** One listed container, or nothing for anything that is not one. Every string is cut to one short line of text. */
function moduleOn(raw: unknown): ModuleOn[] {
  if (typeof raw !== 'object' || raw === null) return []
  const one = raw as Record<string, unknown>
  if (typeof one.module !== 'string' || !MODULE.test(one.module)) return []
  const door = typeof one.door === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(one.door) ? one.door : null
  const skills = Array.isArray(one.skills) ? one.skills.filter((name): name is string => typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(name)).slice(0, 16) : []
  const says = oneLine(one.says)
  return [{ module: one.module, name: oneLine(one.name, 80) || one.module, summary: oneLine(one.summary), ...(says ? { says } : {}), door, skills, ...changesOf(one) }]
}

/** One installed module absent from the kehikko, with what it says there; nothing for anything else. */
function absentOne(raw: unknown): AbsentModule[] {
  if (typeof raw !== 'object' || raw === null) return []
  const one = raw as Record<string, unknown>
  const says = oneLine(one.says)
  if (typeof one.module !== 'string' || !MODULE.test(one.module) || !says) return []
  return [{ module: one.module, name: oneLine(one.name, 80) || one.module, says }]
}

function isDoor(raw: unknown): raw is SessionDoor {
  if (typeof raw !== 'object' || raw === null) return false
  const door = raw as Record<string, unknown>
  if (typeof door.module !== 'string' || typeof door.name !== 'string' || typeof door.url !== 'string') return false
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(door.name)) return false
  try {
    const url = new URL(door.url)
    return (url.protocol === 'http:' || url.protocol === 'https:') && ['127.0.0.1', 'localhost'].includes(url.hostname)
  } catch {
    return false
  }
}

/** A door's name as an MCP server's name in OpenCode: letters, digits, `_` and `-` (its tools are called `<name>_<tool>`). */
export function serverName(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'kehikot'
}

/** One door as OpenCode's configuration says a remote MCP server (opencode.ai/docs/mcp-servers). */
export interface McpEntry {
  type: 'remote'
  url: string
  enabled: true
  /** A Kehikot door is on this computer and asks for no sign-in: OpenCode is told not to look for OAuth. */
  oauth: false
  /** The launch key as the bearer token, by name (`{env:…}`, which OpenCode substitutes): see `mcpOf`. */
  headers?: { Authorization: string }
}

/**
 * The `mcp` table that gives one OpenCode process these doors, for the session's own
 * `opencode.json` (skills.ts): `{ <name>: { type: "remote", url, enabled: true, oauth: false } }`.
 * OpenCode merges it over the person's configuration, so a door under a name the person's config
 * also uses replaces its address for this process; their other servers are kept.
 *
 * ## The token is in a file of the session's own
 *
 * The door's address carries the place token (protocol 2.4.0, `PLACE_PARAM`): a pointer, not a
 * credential — it names one conversation's record and grants nothing a call could not do by naming
 * the place. It is in a 0600 file in the session's 0700 folder, never on a command line.
 *
 * ## The launch key is named, not written
 *
 * A host that keeps a launch secret (protocol 2.148.0) answers a door only with it, as the bearer
 * token. Each door's header names it, `Authorization: Bearer {env:KEHIKOT_LAUNCH_SECRET}`, which
 * OpenCode substitutes from its environment (opencode.ai/docs/mcp-servers: `{env:NAME}` in
 * `headers`); the session runs with this module's environment (`personEnv` keeps the variable), so
 * the key is in no file. Without a secret (an older host) the doors are as they were.
 */
export function mcpOf(doors: readonly SessionDoor[], secret: string | null = launchKey()): Record<string, McpEntry> {
  const out: Record<string, McpEntry> = {}
  const key = secret ? { headers: { Authorization: `Bearer {env:${LAUNCH_SECRET_ENV}}` } } : {}
  for (const door of doors) {
    const name = serverName(door.name)
    if (Object.hasOwn(out, name)) continue
    out[name] = { type: 'remote', url: door.url, enabled: true, oauth: false, ...key }
  }
  return out
}

/** Where a session's folders are kept: this user's temporary folder, readable by this user alone. */
export function configDirOf(base = tmpdir()): string {
  return join(base, `kehikot-opencode-${process.getuid?.() ?? 'user'}`)
}

export function removeConfig(file: string | null): void {
  if (!file) return
  try {
    rmSync(file, { force: true })
  } catch {
    /* Gone already. */
  }
}
