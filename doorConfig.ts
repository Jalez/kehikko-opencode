import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ID } from './manifest.ts'
import { LAUNCH_SECRET_ENV } from 'kehikot-module-protocol/serve'
import { sessionDoors, type SessionDoor, serverName } from 'kehikot-agent-kit/serve/host-place'
export { hostChangesOf, kehikkoSkillsOf, onStartingHost, type DoorsAsked, type ModuleOn, type SessionDoor, type HostPlace } from 'kehikot-agent-kit/serve/host-place'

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

/** The name this module's own door goes under in a session's config when the host did not hand it (`withOwnDoor`): the one the notes name. */
export const OWN_DOOR = 'kehikko-opencode'
export const { withOwnDoor, hostOrigins, launchKey, hostDoors, hostPlace } = sessionDoors(ID, OWN_DOOR, () => process.env)
export const freshToken = (): string => randomBytes(32).toString('base64url')

/** A door's name as an MCP server's name in OpenCode: letters, digits, `_` and `-` (its tools are called `<name>_<tool>`). */
export { serverName }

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
