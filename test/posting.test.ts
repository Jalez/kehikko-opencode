import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { UNCHECKED_SAID, checkPosting, type Posting } from 'kehikot-agent-kit/serve/posting'

import { CLEAR, guard, type GuardNeeds } from '../context.ts'
import { folderOf, postingPort, saidVars } from '../posting.ts'
import { TELL_ENV } from '../live.ts'
// @ts-expect-error: the plugin is plain JavaScript, as OpenCode loads it.
import { KehikotPlugin } from '../plugin/opencode/kehikot.js'

const SESSION = 'ses_0a1b2c3d4e5f6a7b8c9d0e1f2a'
const TOKEN = 'T0kenT0kenT0kenT0kenT0kenT0kenT0kenT0ken_-x'
const CLEARED = JSON.stringify(CLEAR)
const POST = 'gh pr create --title "Faster" --body "It opens faster."'
const heard: { url: string; body: string }[] = []
let answer = { status: 200, body: CLEARED }
let server: Server
let origin = ''
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'posting-')))

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      heard.push({ url: request.url ?? '', body })
      response.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.status === 204 ? undefined : answer.body)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.close()
  rmSync(scratch, { recursive: true, force: true })
})

/** `fetch` as the plugin uses it: the test document replaces the global one with a browser's. */
const plainFetch = (url: string, init: RequestInit) => Bun.fetch(url, { ...init, signal: undefined })

/** What became of a command in the plugin: `ran`, or refused in the words of the kit. */
async function became(command: string, more: { at?: string; token?: string; session?: string; tool?: string; env?: Record<string, string> } = {}) {
  const kit = mkdtempSync(join(scratch, 'kit-'))
  writeFileSync(join(kit, 'token'), more.token ?? TOKEN)
  writeFileSync(join(kit, 'origin'), more.at ?? origin)
  const env = { [TELL_ENV.port]: '9', [TELL_ENV.secret]: 'ab'.repeat(24), [TELL_ENV.session]: 'ses_kehikot0123456789abcdef01234567', KEHIKOT_GUARD_WAIT: '0', ...more.env }
  const hooks = await KehikotPlugin({ client: {} }, { env, kit, fetch: plainFetch })
  try {
    await hooks['tool.execute.before']({ tool: more.tool ?? 'bash', sessionID: more.session ?? SESSION, callID: 'c' }, { args: { command, workdir: '/p' } })
    return 'ran'
  } catch (error) {
    expect((error as Error).message).toBe(UNCHECKED_SAID)
    return 'refused'
  }
}
const NOWHERE = 'http://127.0.0.1:9'

describe('the plugin and a command that may post (the names of the person’s other projects)', () => {
  test('it runs on an answer that says it was checked, and on nothing less; another command runs as before', async () => {
    for (const [status, body, post] of [
      [200, CLEARED, 'ran'],
      [204, '', 'refused'],
      [200, '{"ok":true}', 'refused'],
      [200, '', 'refused'],
      [403, '{"ok":false}', 'refused'],
      [500, CLEARED, 'refused'],
      [503, CLEARED, 'refused'],
    ] as const) {
      answer = { status, body }
      expect([status, body, await became(POST)]).toEqual([status, body, post])
      expect([status, body, await became('git status')]).toEqual([status, body, 'ran'])
    }
  })

  test('the module is told, with the folder the command names; KEHIKOT_DIRECT does not pass it', async () => {
    answer = { status: 200, body: CLEARED }
    heard.length = 0
    expect(await became(POST, { env: { KEHIKOT_DIRECT: '1' } })).toBe('ran')
    const asked = new URL(`http://x${heard.at(-1)!.url}`).searchParams
    expect([asked.get('posts'), asked.get('direct'), JSON.parse(heard.at(-1)!.body).args]).toEqual(['1', '1', { command: POST, workdir: '/p' }])
    expect(saidVars(new URLSearchParams({ tmpdir: '/var/t' }))).toEqual({ TMPDIR: '/var/t' })
  })

  test('nobody there, no key, no session: refused, and every other command still runs', async () => {
    for (const more of [{ at: NOWHERE }, { token: '' }, { session: 'none' }]) expect([more, await became(POST, more), await became('bun test', more)]).toEqual([more, 'refused', 'ran'])
    expect(await became('git push', { at: NOWHERE, tool: 'read' })).toBe('ran')
  })

  test('a long text that only has some of the words is looked at in one pass', async () => {
    const began = Date.now()
    expect(await became('gh issue git api release '.repeat(40_000), { at: NOWHERE })).toBe('ran')
    expect(Date.now() - began).toBeLessThan(2_000)
  })

  test('every spelling that posts is known without the module, and what only reads is not', async () => {
    for (const command of ['git push', 'git -C x push -u origin HEAD', 'cd x && git push', 'echo hi\ngit push', 'rtk gh pr edit 4 -b x', '/opt/homebrew/bin/gh issue comment 4 -b x', 'gh -R a/b pr create -t x', 'gh release create v1', 'gh api -X PATCH repos/a/b/pulls/1', 'gh api repos/a/b/issues -ftitle=x', `gh api graphql -f query='mutation { x }'`]) expect([command, await became(command, { at: NOWHERE })]).toEqual([command, 'refused'])
    for (const command of ['git status', 'gh pr view 4 --comments', 'gh pr list', 'gh api repos/a/b/pulls/1', 'bun test', 'ls highpr']) expect([command, await became(command, { at: NOWHERE })]).toEqual([command, 'ran'])
  })
})

describe('the module’s answer', () => {
  const asked = (command: string, more: { direct?: boolean; posting?: Posting; sure?: boolean } = {}) => {
    const seen: { command: string; cwd: string | null; vars: unknown }[] = []
    const needs = {
      program: { isId: () => true },
      startedOf: () => null,
      keptGuards: () => ({ at: Date.now(), guards: [] }),
      keepGuards: () => {},
      posting: async (text: string, cwd: string | null, vars: unknown) => (seen.push({ command: text, cwd, vars }), more.posting ?? { action: 'clear' }),
    } as unknown as GuardNeeds
    return guard({ session: SESSION, token: TOKEN, call: { tool: 'bash', args: { command, workdir: '/p' }, cwd: '/w' }, direct: more.direct, posting: { sure: more.sure ?? true, vars: { TMPDIR: '/t' } } }, needs).then((said) => ({ said, seen }))
  }

  test('checked: said so, only when the hook asks for that', async () => {
    expect(await asked('git push')).toEqual({ said: CLEAR, seen: [{ command: 'git push', cwd: '/p', vars: { TMPDIR: '/t' } }] })
    expect((await asked('git push', { sure: false })).said).toBeNull()
  })

  test('refused in the kit’s words, direct or not; not known: ask again', async () => {
    for (const direct of [false, true]) expect((await asked('git push', { direct, posting: { action: 'refuse', why: 'Line 4.' } })).said as unknown).toEqual({ action: 'deny', says: 'Line 4.' })
    expect((await asked('git push', { posting: { action: 'unknown' } })).said).toBe('unknown')
  })

  test('a call runs in the folder it names itself, else in the session’s', () => {
    expect(folderOf({}, '/p')).toBe('/p')
    for (const key of ['Cwd', 'cwd', 'workdir']) expect([folderOf({ [key]: '/q' }, '/p'), folderOf({ [key]: 'sub' }, '/p'), folderOf({ [key]: 'sub' }, null)]).toEqual(['/q', '/p/sub', null])
  })

  /* Every name is invented. */
  test('end to end: the host is asked, its answer refuses, and nothing said holds the name', async () => {
    const repo = mkdtempSync(join(scratch, 'repo-'))
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args])
    git('init', '-q', '-b', 'main')
    git('remote', 'add', 'origin', 'https://github.com/acme/our-app.git')
    git('commit', '-q', '--allow-empty', '-m', 'Seen in quill-harbor')
    const port = postingPort({}, { KEHIKOT_ORIGIN: origin, KEHIKOT_ORIGINS: origin }, ((url: string, init: RequestInit) => Bun.fetch(url, { ...init, signal: undefined })) as unknown as typeof fetch)
    heard.length = 0
    answer = { status: 200, body: JSON.stringify({ ok: true, named: [{ field: '0', line: 1 }] }) }
    const said = await checkPosting('git push', repo, port)
    expect(heard.map(({ url, body }) => [url, JSON.parse(body)])).toEqual([['/host/public-text', { target: 'acme/our-app', fields: [{ field: '0', text: 'Seen in quill-harbor\n' }] }]])
    expect(said.action === 'refuse' && said.why).toMatch(/the message of commit [0-9a-f]+, line 1/)
    expect(JSON.stringify(said)).not.toContain('quill-harbor')
    expect([await port.read(repo), await port.read('/dev/zero')]).toEqual([null, null])
    answer = { status: 503, body: '{}' }
    expect(await checkPosting('git push', repo, port)).toEqual({ action: 'unknown' })
  })
})
