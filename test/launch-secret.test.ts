import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { mintLaunchSecret } from 'kehikot-module-protocol/serve'

import { hostPlace, launchKey, mcpOf, type SessionDoor } from '../doorConfig.ts'
// @ts-expect-error -- the plugin is plain JavaScript that OpenCode loads; it has no types.
import { KehikotPlugin } from '../plugin/opencode/kehikot.js'

/* Protocol 2.148.0: a host that keeps a launch secret answers a program's door only with it. An OpenCode
   session's doors name it (`{env:KEHIKOT_LAUNCH_SECRET}`, which OpenCode substitutes), never the key; this
   module's own write to the host carries it; and the plugin's calls to this module (state, context,
   guard, /kehikot-here) carry it beside their ticket. Without one, nothing changes. */

const DOORS: SessionDoor[] = [{ module: 'kehikot.notes', name: 'notes', url: 'http://127.0.0.1:4170/m/kehikot.notes/mcp?kehikot-place=t', transport: 'http' }]
const SECRET = mintLaunchSecret()

describe('the doors a session is given', () => {
  test('name the launch key as the bearer token for OpenCode to substitute, never the key', () => {
    const doors = mcpOf(DOORS, SECRET)
    expect(doors.notes).toEqual({ type: 'remote', url: DOORS[0]!.url, enabled: true, oauth: false, headers: { Authorization: 'Bearer {env:KEHIKOT_LAUNCH_SECRET}' } })
    expect(JSON.stringify(doors)).not.toContain(SECRET)
  })

  test('without a secret (an older host) they are as they were', () => {
    expect(mcpOf(DOORS, null).notes).toEqual({ type: 'remote', url: DOORS[0]!.url, enabled: true, oauth: false })
  })
})

describe('the module’s own POST /host/place', () => {
  const ask = async (env: Record<string, string>) => {
    let sent: Headers | null = null
    await hostPlace(
      { projectPath: '/p', projectId: null, token: 'a'.repeat(43), kehikko: null },
      {
        env: { KEHIKOT_HOST: 'http://127.0.0.1:4170', ...env },
        fetch: (async (_url: string, init: RequestInit) => {
          sent = new Headers(init.headers)
          return Response.json({ ok: false })
        }) as unknown as typeof fetch,
      },
    )
    return sent as Headers | null
  }

  test('carries the launch key when the module was started with one, and nothing new without', async () => {
    expect((await ask({ KEHIKOT_LAUNCH_SECRET: SECRET }))?.get('authorization')).toBe(`Bearer ${SECRET}`)
    expect((await ask({}))?.get('authorization')).toBeNull()
  })
})

describe('the plugin’s /kehikot-here', () => {
  const here = async (env: Record<string, string>) => {
    const kit = join(mkdtempSync(join(tmpdir(), 'kehikko-opencode-launch-')), 'kehikot')
    mkdirSync(kit)
    writeFileSync(join(kit, 'origin'), 'http://127.0.0.1:9')
    const sent: Record<string, string>[] = []
    const fetch = async (_url: string, init: { headers?: Record<string, string> } = {}) => {
      sent.push(init.headers ?? {})
      return { ok: true, status: 200, text: async () => 'Kehikot: assigned.', json: async () => ({}) }
    }
    const hooks = await KehikotPlugin({ client: {} }, { env: { KEHIKOT_OPENCODE_TOOLS: '1', ...env }, kit, fetch, sayAfter: 0, readyAfter: 0 })
    await hooks.tool.kehikot_here.execute({ say: '' }, { sessionID: 'ses_0a1b2c3d4e5f6a7b8c9d0e1f2a' })
    return sent.at(-1) ?? {}
  }

  test('carries the launch key from the session’s environment, and nothing for a misspelt one', async () => {
    expect((await here({ KEHIKOT_LAUNCH_SECRET: SECRET })).authorization).toBe(`Bearer ${SECRET}`)
    expect((await here({ KEHIKOT_LAUNCH_SECRET: 'not a key' })).authorization).toBeUndefined()
  })
})

/* docs/launch-secret.md in the host: before the host requires the key it hands modules none, so the key the
   sessions carry is read from the host's file (protocol 2.178.0, `launchKeyOf`) — and is in their doors the
   day the host starts asking. */
describe('the key before the host asks for it', () => {
  test('the one this module was started with, else the host’s file for its port, else none', () => {
    const dir = mkdtempSync(join(tmpdir(), 'opencode-launch-key-'))
    const launch = join(dir, 'launch')
    mkdirSync(launch, { mode: 0o700 })
    const kept = mintLaunchSecret()
    writeFileSync(join(launch, '4180'), `${kept}\n`, { mode: 0o600 })
    const env = { KEHIKOT_HOST: 'http://127.0.0.1:4180', KEHIKOT_LAUNCH_DIR: launch }
    expect(launchKey(env)).toBe(kept)
    expect(launchKey({ ...env, KEHIKOT_LAUNCH_SECRET: SECRET })).toBe(SECRET)
    expect(launchKey({ KEHIKOT_HOST: 'http://127.0.0.1:4181', KEHIKOT_LAUNCH_DIR: launch })).toBeNull()
    expect(mcpOf(DOORS, launchKey(env)).notes).toMatchObject({ headers: { Authorization: 'Bearer {env:KEHIKOT_LAUNCH_SECRET}' } })
    expect(mcpOf(DOORS, launchKey({ KEHIKOT_HOST: 'http://127.0.0.1:4181', KEHIKOT_LAUNCH_DIR: launch })).notes).not.toHaveProperty('headers')
  })
})
