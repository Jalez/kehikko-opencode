import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync, statSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { unguardedHook } from '../context.ts'
import { TELL_ENV } from '../live.ts'
import { removeKit, serveFrom, servedOrigin, sessionKit } from '../skills.ts'
// @ts-expect-error: the plugin is plain JavaScript, as OpenCode loads it.
import { KehikotPlugin } from '../plugin/opencode/kehikot.js'

/**
 * The plugin a session is given (`plugin/opencode/kehikot.js`): called the way OpenCode calls a
 * plugin, with its hooks and bus events fired as OpenCode fires them, against a server that writes
 * down what it was sent. Then the same file loaded by the stand-in `opencode` from a session's own
 * folder, as a process.
 */

const RUN = 'ses_kehikot0123456789abcdef01234567'
const SESSION = 'ses_0a1b2c3d4e5f6a7b8c9d0e1f2a'
const CHILD = 'ses_0a1b2c3d4e5f6a7b8c9d0e1fff'
const SECRET = 'ab'.repeat(24)
const TOKEN = 'T'.repeat(43)

interface Heard {
  url: string
  ticket: string | undefined
  body?: string
}
const heard: Heard[] = []
let server: Server
let port = 0
const made: string[] = []
const scratch = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-opencode-plugin-')))
  made.push(dir)
  return dir
}

beforeAll(async () => {
  server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    heard.push({ url: request.url ?? '', ticket: request.headers['x-module-ticket'] as string | undefined, ...(body ? { body } : {}) })
    const url = new URL(request.url ?? '/', 'http://x')
    /* A stand-in for the module's guard door: `bun test` is run through a queue, `tsc` refused, anything else as written. */
    if (url.pathname === '/api/guard') {
      const command = (JSON.parse(body || '{}') as { args?: { command?: string } }).args?.command ?? ''
      const posted = JSON.parse(body || '{}') as { tool?: string; args?: Record<string, unknown>; cwd?: string }
      if (posted.tool && posted.tool !== 'bash') {
        if (request.headers['x-module-ticket'] !== TOKEN) return void response.writeHead(204).end()
        const file = String(posted.args?.filePath ?? posted.args?.path ?? posted.args?.patchText ?? '')
        const inMain = file.includes('/main/') || (!file.startsWith('/') && posted.cwd?.includes('/main'))
        response.setHeader('content-type', 'application/json')
        return inMain ? void response.end(JSON.stringify({ action: 'deny', says: 'Refused by Worktrees: make a worktree.' })) : void response.writeHead(204).end()
      }
      if (request.headers['x-module-ticket'] !== TOKEN || url.searchParams.get('direct') === '1') return void response.writeHead(204).end()
      response.setHeader('content-type', 'application/json')
      if (command.startsWith('bun test')) return void response.end(JSON.stringify({ action: 'rewrite', command: `queue run -- '${command}'`, says: 'Queue ran this command through its own instead.' }))
      if (command.startsWith('tsc')) return void response.end(JSON.stringify({ action: 'deny', says: 'Refused by Queue.' }))
      if (command === 'broken') return void response.end('not json')
      return void response.writeHead(204).end()
    }
    if (url.pathname === '/api/context') {
      if (request.headers['x-module-ticket'] !== TOKEN) return void response.writeHead(204).end()
      response.setHeader('content-type', 'application/json')
      return void response.end(JSON.stringify({ hookSpecificOutput: { hookEventName: url.searchParams.get('event'), additionalContext: `Kehikot: told at ${url.searchParams.get('event')}` } }))
    }
    if (url.pathname === '/api/here') return void response.end(`Kehikot: Assigned (${url.searchParams.get('session')}, "${url.searchParams.get('say')}").\n`)
    response.writeHead(204).end()
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  port = (server.address() as AddressInfo).port
})
afterAll(() => {
  server.close()
  for (const dir of made) removeKit(dir)
})

/** The `kehikot/` folder `sessionKit` writes beside the plugin: the token and the module's origin. */
function kitOf(token: string | null = TOKEN): string {
  const dir = scratch()
  mkdirSync(join(dir, 'kehikot'))
  if (token) writeFileSync(join(dir, 'kehikot', 'token'), token)
  writeFileSync(join(dir, 'kehikot', 'origin'), `http://127.0.0.1:${port}`)
  return join(dir, 'kehikot')
}
const env = (more: Record<string, string> = {}) => ({ [TELL_ENV.port]: String(port), [TELL_ENV.secret]: SECRET, [TELL_ENV.session]: RUN, KEHIKOT_OPENCODE_TOOLS: '1', ...more })
const words = () => heard.filter((one) => one.url.startsWith('/api/state')).map((one) => new URL(one.url, 'http://x').searchParams.get('event'))
const ev = (type: string, properties: Record<string, unknown>) => ({ event: { id: 'evt_1', type, properties } })

/** `fetch` as the plugin uses it, over node's http: the test document replaces the global one with a browser's. */
const nodeFetch = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new Promise((done, fail) => {
    const req = httpRequest(url, { method: init.method ?? 'GET', headers: init.headers ?? {} }, (response) => {
      let body = ''
      response.on('data', (chunk) => (body += chunk))
      response.on('end', () => done({ ok: (response.statusCode ?? 0) < 300, status: response.statusCode, text: async () => body, json: async () => JSON.parse(body) }))
    })
    req.on('error', fail)
    req.end(init.body)
  })

async function plugin(more: { env?: Record<string, string>; kit?: string; client?: unknown; sayAfter?: number; readyAfter?: number; guardEvery?: number } = {}) {
  heard.length = 0
  return KehikotPlugin({ client: more.client ?? {} }, { env: more.env ?? env(), kit: more.kit ?? kitOf(), sayAfter: more.sayAfter ?? 0, readyAfter: more.readyAfter ?? 0, fetch: nodeFetch, ...(more.guardEvery !== undefined ? { guardEvery: more.guardEvery } : {}) })
}

describe('at its prompt before any turn: Ready (verified against the source of OpenCode v1.19.5)', () => {
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
  /** `client.session.status()` as OpenCode answers it: only sessions busy or retrying are listed (session/status.ts). */
  const listing = (data: Record<string, unknown>) => ({ session: { status: async () => ({ data }) } })

  test('the conversation it was opened on, absent from OpenCode’s status list, is said Ready once', async () => {
    await plugin({ env: env({ KEHIKOT_OPENCODE_OPENED: SESSION }), client: listing({}) })
    await pause(30)
    expect(heard.filter((one) => one.url.startsWith('/api/state')).map((one) => one.url)).toEqual([`/api/state?event=Ready&session=${RUN}&thread=${SESSION}`])
  })

  test('one OpenCode lists as busy or retrying is not; nor one the module’s own sentence is about to go to; nor any when none was opened', async () => {
    await plugin({ env: env({ KEHIKOT_OPENCODE_OPENED: SESSION }), client: listing({ [SESSION]: { type: 'busy' } }) })
    await pause(30)
    expect(words()).toEqual([])
    await plugin({ env: env({ KEHIKOT_OPENCODE_OPENED: SESSION, KEHIKOT_OPENCODE_SAY: 'Kehikot restarted.', KEHIKOT_OPENCODE_SAY_TO: SESSION }), client: listing({}), sayAfter: 10_000 })
    await pause(30)
    expect(words()).toEqual([])
    await plugin({ client: listing({}) })
    await pause(30)
    expect(words()).toEqual([])
  })

  test('a status list that cannot be asked is a process just started: Ready all the same, unless a prompt came first', async () => {
    await plugin({ env: env({ KEHIKOT_OPENCODE_OPENED: SESSION }), client: {} })
    await pause(30)
    expect(words()).toEqual(['Ready'])
    const hooks = await plugin({ env: env({ KEHIKOT_OPENCODE_OPENED: SESSION }), client: {}, readyAfter: 20 })
    await hooks['chat.message']({ sessionID: SESSION }, { message: { id: 'msg_1' }, parts: [] })
    await pause(60)
    expect(words()).toEqual(['SessionStart', 'UserPromptSubmit'])
  })
})

describe('what the plugin says, and to whom', () => {
  test('a prompt is SessionStart then UserPromptSubmit, each one POST to this computer with the run, the conversation and the secret in a header', async () => {
    const hooks = await plugin()
    const output = { message: { id: 'msg_1' }, parts: [{ id: 'prt_0001', type: 'text', text: 'the person’s words, which are nobody else’s' }] }
    await hooks['chat.message']({ sessionID: SESSION }, output)
    const states = heard.filter((one) => one.url.startsWith('/api/state'))
    expect(states.map((one) => one.url)).toEqual([`/api/state?event=SessionStart&session=${RUN}&thread=${SESSION}`, `/api/state?event=UserPromptSubmit&session=${RUN}&thread=${SESSION}`])
    expect(states.every((one) => one.ticket === SECRET)).toBe(true)
    /* The prompt never leaves. */
    expect(JSON.stringify(heard)).not.toContain('nobody else')
  })

  test('what the module answers is added to the prompt as one synthetic part, after the person’s, in full first and then only what changed', async () => {
    const hooks = await plugin()
    const first = { message: { id: 'msg_1' }, parts: [{ id: 'prt_0001', type: 'text', text: 'hello' }] }
    await hooks['chat.message']({ sessionID: SESSION }, first)
    expect(first.parts).toHaveLength(2)
    expect(first.parts[1]).toMatchObject({ id: 'prt_0001kehikot', type: 'text', synthetic: true, sessionID: SESSION, messageID: 'msg_1', text: 'Kehikot: told at SessionStart\n\nKehikot: told at UserPromptSubmit' })
    expect(heard.filter((one) => one.url.startsWith('/api/context')).every((one) => one.ticket === TOKEN)).toBe(true)
    const second = { message: { id: 'msg_2' }, parts: [{ id: 'prt_0002', type: 'text', text: 'more' }] }
    await hooks['chat.message']({ sessionID: SESSION }, second)
    expect((second.parts[1] as { text: string }).text).toBe('Kehikot: told at UserPromptSubmit')
    /* After a compaction the next prompt is told in full again. */
    await hooks.event(ev('session.compacted', { sessionID: SESSION }))
    const third = { message: { id: 'msg_3' }, parts: [{ id: 'prt_0003', type: 'text', text: 'again' }] }
    await hooks['chat.message']({ sessionID: SESSION }, third)
    expect((third.parts[1] as { text: string }).text).toContain('told at SessionStart')
  })

  test('between tool calls (Jalez/kehikko#558): what the module has for the session follows the tool’s output; a subagent’s call asks nothing', async () => {
    const hooks = await plugin()
    const output = { title: 'read', output: 'the file', metadata: {} }
    await hooks['tool.execute.after']({ tool: 'read', sessionID: SESSION, callID: 'c' }, output)
    expect(output.output).toBe('the file\n\nKehikot: told at PostToolUse')
    expect(heard.map((one) => one.url)).toContain(`/api/context?event=PostToolUse&session=${SESSION}`)
    heard.length = 0
    await hooks.event(ev('session.created', { info: { id: CHILD, parentID: SESSION, title: 'Look (@explore subagent)' } }))
    const child = { title: 'grep', output: 'found', metadata: {} }
    await hooks['tool.execute.after']({ tool: 'grep', sessionID: CHILD, callID: 'x' }, child)
    expect(child.output).toBe('found')
    expect(heard.some((one) => one.url.startsWith('/api/context'))).toBe(false)
  })

  test('with no token there is nothing to be told with, and the prompt is left as it was', async () => {
    const hooks = await plugin({ kit: kitOf(null) })
    const output = { message: { id: 'msg_1' }, parts: [{ id: 'prt_0001', type: 'text', text: 'hello' }] }
    await hooks['chat.message']({ sessionID: SESSION }, output)
    expect(output.parts).toHaveLength(1)
  })

  test('OpenCode’s bus: working, an approval or a question on screen, back to work, an interrupt, finished — each change once', async () => {
    const hooks = await plugin()
    await hooks['tool.execute.after']({ tool: 'read', sessionID: SESSION, callID: 'c' })
    await hooks['tool.execute.after']({ tool: 'read', sessionID: SESSION, callID: 'd' })
    await hooks.event(ev('permission.asked', { id: 'per_1', sessionID: SESSION }))
    await hooks.event(ev('permission.replied', { sessionID: SESSION, requestID: 'per_1', reply: 'once' }))
    await hooks.event(ev('question.asked', { id: 'que_1', sessionID: SESSION, questions: [] }))
    await hooks.event(ev('question.rejected', { sessionID: SESSION, requestID: 'que_1' }))
    await hooks.event(ev('session.error', { sessionID: SESSION, error: { name: 'MessageAbortedError' } }))
    await hooks.event(ev('session.status', { sessionID: SESSION, status: { type: 'idle' } }))
    await hooks.event(ev('session.idle', { sessionID: SESSION }))
    expect(words()).toEqual(['PostToolUse', 'PermissionRequest', 'PostToolUse', 'AskUser', 'PostToolUse', 'Interrupt', 'Stop'])
  })

  test('a subagent is a child session: its start and finish carry its id, agent and task; what it asks for is said of the conversation it belongs to', async () => {
    const hooks = await plugin()
    await hooks.event(ev('session.created', { info: { id: CHILD, parentID: SESSION, title: 'Find where chimes play (@explore subagent)' } }))
    await hooks.event(ev('permission.asked', { id: 'per_2', sessionID: CHILD }))
    await hooks['tool.execute.after']({ tool: 'grep', sessionID: CHILD, callID: 'x' })
    await hooks.event(ev('session.status', { sessionID: CHILD, status: { type: 'busy' } }))
    await hooks.event(ev('session.status', { sessionID: CHILD, status: { type: 'idle' } }))
    await hooks.event(ev('session.idle', { sessionID: CHILD }))
    const urls = heard.map((one) => one.url)
    expect(urls).toEqual([
      `/api/state?event=SubagentStart&session=${RUN}&agent=${CHILD}&type=explore&task=Find+where+chimes+play`,
      `/api/state?event=PermissionRequest&session=${RUN}&thread=${SESSION}`,
      `/api/state?event=SubagentStop&session=${RUN}&agent=${CHILD}&type=explore&task=Find+where+chimes+play`,
    ])
    /* A child's prompt is never told the session's notes, but at its first, what a subagent is told (protocol 2.61.0), asked with the conversation's id. */
    heard.length = 0
    const output = { message: { id: 'msg_9' }, parts: [{ id: 'prt_0009', type: 'text', text: 'brief' }] as unknown[] }
    await hooks['chat.message']({ sessionID: CHILD }, output)
    expect(heard.map((one) => one.url)).toEqual([`/api/context?event=SubagentStart&session=${SESSION}`])
    expect(output.parts[1]).toMatchObject({ id: 'prt_0009kehikot', synthetic: true, sessionID: CHILD, messageID: 'msg_9', text: 'Kehikot: told at SubagentStart' })
    const again = { message: { id: 'msg_10' }, parts: [] as unknown[] }
    await hooks['chat.message']({ sessionID: CHILD }, again)
    expect(again.parts).toEqual([])
  })

  describe('edit guards (protocol 2.80.0): the tools the module names in tools.json, only the args it names', () => {
    const TOOLS = { bash: ['command'], edit: ['filePath', 'path'], write: ['filePath', 'path'], patch: ['patchText'] }
    const withTools = () => {
      const kit = kitOf()
      writeFileSync(join(kit, 'tools.json'), JSON.stringify(TOOLS))
      return kit
    }
    const editPlugin = (kit: string, directory?: string) => KehikotPlugin({ client: {}, ...(directory ? { directory } : {}) }, { env: env(), kit, sayAfter: 0, readyAfter: 0, fetch: nodeFetch })

    test('an edit in a main checkout is refused with the module’s words; only the path and the session’s folder are sent', async () => {
      const hooks = await editPlugin(withTools(), '/p/main')
      const output = { args: { filePath: '/p/main/a.ts', oldString: 'secret', newString: 'x' } }
      await expect(hooks['tool.execute.before']({ tool: 'edit', sessionID: SESSION, callID: 'c1' }, output)).rejects.toThrow('make a worktree')
      const asked = heard.find((one) => one.url.startsWith('/api/guard'))!
      expect(JSON.parse(asked.body!)).toEqual({ tool: 'edit', args: { filePath: '/p/main/a.ts' }, cwd: '/p/main' })
      const relative = { args: { path: 'a.ts', content: 'x' } }
      await expect(hooks['tool.execute.before']({ tool: 'write', sessionID: SESSION, callID: 'c2' }, relative)).rejects.toThrow('make a worktree')
    })

    test('an edit in a worktree runs as written', async () => {
      const hooks = await editPlugin(withTools(), '/p/app-worktrees/x')
      const output = { args: { filePath: '/p/app-worktrees/x/a.ts', oldString: 'a', newString: 'b' } }
      await hooks['tool.execute.before']({ tool: 'edit', sessionID: SESSION, callID: 'c3' }, output)
      expect(output.args).toEqual({ filePath: '/p/app-worktrees/x/a.ts', oldString: 'a', newString: 'b' })
      const patch = { args: { patchText: '*** Begin Patch\n*** Add File: /p/main/b.ts\n*** End Patch' } }
      await expect(hooks['tool.execute.before']({ tool: 'patch', sessionID: SESSION, callID: 'c4' }, patch)).rejects.toThrow('make a worktree')
    })

    test('without the module’s list, only the shell is asked about: an edit is not sent', async () => {
      const hooks = await plugin()
      await hooks['tool.execute.before']({ tool: 'edit', sessionID: SESSION, callID: 'c5' }, { args: { filePath: '/p/main/a.ts' } })
      expect(heard.filter((one) => one.url.startsWith('/api/guard'))).toHaveLength(0)
    })
  })

  describe('guards (protocol 2.61.0; OpenCode passes the args it runs to tool.execute.before, session/tools.ts at v1.19.5)', () => {
    const call = (command: unknown, sessionID = SESSION, tool = 'bash', callID = 'call_1') => ({ input: { tool, sessionID, callID }, output: { args: { command, description: 'd' } } })

    test('a rewrite replaces the command OpenCode runs, the command posted in the body with the token; the module’s words go before its output', async () => {
      const hooks = await plugin()
      const { input, output } = call('bun test --watch')
      await hooks['tool.execute.before'](input, output)
      expect(output.args).toEqual({ command: "queue run -- 'bun test --watch'", description: 'd' })
      const asked = heard.find((one) => one.url.startsWith('/api/guard'))!
      expect(asked.url).toBe(`/api/guard?session=${SESSION}&direct=0`)
      expect(asked.ticket).toBe(TOKEN)
      /* Only the args the guards read: the description stays in OpenCode. */
      expect(JSON.parse(asked.body!)).toEqual({ tool: 'bash', args: { command: 'bun test --watch' } })
      const result = { title: 't', output: 'ok', metadata: {} }
      await hooks['tool.execute.after']({ ...input, args: output.args }, result)
      /* The guard's words before the output; after it, what the module has for the session between tool calls (#558: the stand-in always has some). */
      expect(result.output).toBe('Kehikot: Queue ran this command through its own instead.\n\nok\n\nKehikot: told at PostToolUse')
      /* Once: another call's output is its own. */
      const other = { title: 't', output: 'plain', metadata: {} }
      await hooks['tool.execute.after']({ ...input, callID: 'call_2' }, other)
      expect(other.output).toBe('plain\n\nKehikot: told at PostToolUse')
    })

    test('a refusal throws the module’s words, which OpenCode makes the tool’s error', async () => {
      const hooks = await plugin()
      const { input, output } = call('tsc --noEmit')
      await expect(hooks['tool.execute.before'](input, output)).rejects.toThrow('Refused by Queue.')
      expect(output.args.command).toBe('tsc --noEmit')
    })

    test('a subagent’s command is held the same, asked with the conversation it belongs to', async () => {
      const hooks = await plugin()
      await hooks.event(ev('session.created', { info: { id: CHILD, parentID: SESSION, title: 'Run the tests (@general subagent)' } }))
      const { input, output } = call('bun test', CHILD)
      await hooks['tool.execute.before'](input, output)
      expect(output.args.command).toBe("queue run -- 'bun test'")
      expect(heard.find((one) => one.url.startsWith('/api/guard'))!.url).toBe(`/api/guard?session=${SESSION}&direct=0`)
    })

    test('no answer, another command, another tool, KEHIKOT_DIRECT, no token, nobody listening, a garbled answer: the args are untouched and nothing is thrown', async () => {
      const untouched = async (hooks: Awaited<ReturnType<typeof plugin>>, command: unknown, tool = 'bash') => {
        const { input, output } = call(command, SESSION, tool)
        await hooks['tool.execute.before'](input, output)
        expect(output.args).toEqual({ command, description: 'd' })
      }
      const hooks = await plugin()
      await untouched(hooks, 'ls -la')
      await untouched(hooks, 'broken')
      await untouched(hooks, 'bun test', 'read')
      await untouched(hooks, undefined)
      expect(heard.filter((one) => one.url.startsWith('/api/guard'))).toHaveLength(2)
      await untouched(await plugin({ env: env({ KEHIKOT_DIRECT: '1' }) }), 'bun test')
      expect(heard.find((one) => one.url.startsWith('/api/guard'))!.url).toContain('direct=1')
      await untouched(await plugin({ kit: kitOf(null) }), 'tsc')
      expect(heard.filter((one) => one.url.startsWith('/api/guard'))).toHaveLength(0)
      const gone = scratch()
      mkdirSync(join(gone, 'kehikot'))
      writeFileSync(join(gone, 'kehikot', 'token'), TOKEN)
      writeFileSync(join(gone, 'kehikot', 'origin'), 'http://127.0.0.1:9')
      await untouched(await plugin({ kit: join(gone, 'kehikot'), env: env({ KEHIKOT_GUARD_WAIT: '0' }) }), 'tsc')
    })
  })

  describe('guards while Kehikot restarts: the stable address, then the registration, then the origin; waited for, never skipped silently', () => {
    const call = (command: unknown, callID = 'call_1') => ({ input: { tool: 'bash', sessionID: SESSION, callID }, output: { args: { command, description: 'd' } } })
    /** A port nothing listens on. */
    const deadPort = async () => {
      const closed = createServer()
      await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done))
      const at = (closed.address() as AddressInfo).port
      await new Promise((done) => closed.close(done))
      return at
    }
    /** A server answering `/…/api/guard` by `answer(n)`, n the asks so far: a status, or the stand-in module's answer (`module`). */
    const servers: Server[] = []
    afterAll(() => {
      for (const one of servers) one.close()
    })
    const serve = async (answer: (n: number) => number | 'module', at = 0) => {
      const asked: string[] = []
      const one = createServer(async (request, response) => {
        for await (const _ of request) void _
        asked.push(request.url ?? '')
        const said = answer(asked.length)
        if (said === 'module') {
          response.setHeader('content-type', 'application/json')
          return void response.end(JSON.stringify({ action: 'rewrite', command: 'queue run -- x', says: 'Queue ran this command through its own instead.' }))
        }
        response.writeHead(said).end()
      })
      servers.push(one)
      await new Promise<void>((done) => one.listen(at, '127.0.0.1', done))
      return { port: (one.address() as AddressInfo).port, asked }
    }
    /** A session's `kehikot/` folder naming these places. */
    const kitAt = (where: { origin: string; stable?: string; registration?: string }) => {
      const dir = scratch()
      mkdirSync(join(dir, 'kehikot'))
      writeFileSync(join(dir, 'kehikot', 'token'), TOKEN)
      writeFileSync(join(dir, 'kehikot', 'origin'), where.origin)
      if (where.stable) writeFileSync(join(dir, 'kehikot', 'stable'), where.stable)
      if (where.registration) {
        writeFileSync(join(dir, 'registration.json'), JSON.stringify({ url: where.registration }))
        writeFileSync(join(dir, 'kehikot', 'registration'), join(dir, 'registration.json'))
      }
      return join(dir, 'kehikot')
    }

    test('nobody answers: asked again until the wait runs out, then the command runs as written and the agent is told only that it ran unguarded', async () => {
      const kit = kitAt({ origin: `http://127.0.0.1:${await deadPort()}` })
      const hooks = await plugin({ kit, env: env({ KEHIKOT_GUARD_WAIT: '1' }), guardEvery: 100 })
      const { input, output } = call('bun test')
      const began = Date.now()
      await hooks['tool.execute.before'](input, output)
      expect(Date.now() - began).toBeGreaterThanOrEqual(1000)
      expect(output.args.command).toBe('bun test')
      const result = { title: 't', output: 'ok', metadata: {} }
      await hooks['tool.execute.after'](input, result)
      expect(result.output).toStartWith('Kehikot: Kehikot did not answer (it may be restarting), so this command ran without the guards')
      expect(result.output).not.toMatch(/queue/i)
      expect(result.output).toEndWith('\n\nok')
      expect(existsSync(join(kit, 'away'))).toBe(true)
    })

    test('nobody answers, the module left its line: the agent is told how to hand heavy work to the work queue, in that queue’s words', async () => {
      const kit = kitAt({ origin: `http://127.0.0.1:${await deadPort()}` })
      writeFileSync(join(kit, 'unguarded'), unguardedHook({ name: 'Lane Keeper', run: { test: "'/opt/lane' take -- {command}" }, marks: [] }))
      const hooks = await plugin({ kit, env: env({ KEHIKOT_GUARD_WAIT: '0' }), guardEvery: 100 })
      const { input, output } = call('bun test')
      await hooks['tool.execute.before'](input, output)
      const result = { title: 't', output: 'ok', metadata: {} }
      await hooks['tool.execute.after'](input, result)
      expect(result.output).toContain("through Lane Keeper yourself: `'/opt/lane' take -- <command>`")
      expect(result.output).toEndWith('\n\nok')
    })

    test('the module back on a new port within the wait is found through its registration, and its guard applies', async () => {
      const later = await deadPort()
      const kit = kitAt({ origin: `http://127.0.0.1:${await deadPort()}`, registration: `http://127.0.0.1:${later}` })
      const hooks = await plugin({ kit, env: env({ KEHIKOT_GUARD_WAIT: '10' }), guardEvery: 50 })
      const { input, output } = call('bun test')
      setTimeout(() => void serve(() => 'module', later), 300)
      await hooks['tool.execute.before'](input, output)
      expect(output.args.command).toBe('queue run -- x')
      expect(existsSync(join(kit, 'away'))).toBe(false)
    })

    test('Kehikot’s stable address is asked first, and its 503 while the module comes up is waited out', async () => {
      const host = await serve((n) => (n <= 2 ? 503 : 'module'))
      const kit = kitAt({ origin: `http://127.0.0.1:${await deadPort()}`, stable: `http://127.0.0.1:${host.port}/m/kehikot.opencode` })
      const hooks = await plugin({ kit, env: env({ KEHIKOT_GUARD_WAIT: '10' }), guardEvery: 50 })
      const { input, output } = call('bun test')
      await hooks['tool.execute.before'](input, output)
      expect(output.args.command).toBe('queue run -- x')
      expect(host.asked).toHaveLength(3)
      expect(host.asked[0]).toBe(`/m/kehikot.opencode/api/guard?session=${SESSION}&direct=0`)
    })

    test('the module’s own 503 (its host away, no guards kept) is asked again; any other refusal from everyone passes quietly', async () => {
      const module = await serve((n) => (n === 1 ? 503 : 'module'))
      const hooks = await plugin({ kit: kitAt({ origin: `http://127.0.0.1:${module.port}` }), env: env({ KEHIKOT_GUARD_WAIT: '10' }), guardEvery: 50 })
      const first = call('bun test')
      await hooks['tool.execute.before'](first.input, first.output)
      expect(first.output.args.command).toBe('queue run -- x')
      expect(module.asked).toHaveLength(2)

      const odd = await serve(() => 418)
      const quiet = await plugin({ kit: kitAt({ origin: `http://127.0.0.1:${odd.port}` }), env: env({ KEHIKOT_GUARD_WAIT: '10' }), guardEvery: 50 })
      const second = call('bun test')
      await quiet['tool.execute.before'](second.input, second.output)
      expect(second.output.args.command).toBe('bun test')
      expect(odd.asked).toHaveLength(1)
      const result = { title: 't', output: 'ok', metadata: {} }
      await quiet['tool.execute.after'](second.input, result)
      expect(result.output).toBe('ok')
    })

    test('while Kehikot stays away (the marker, five minutes) a command asks once and does not wait; an answer clears the marker', async () => {
      const dead = await deadPort()
      const kit = kitAt({ origin: `http://127.0.0.1:${dead}` })
      writeFileSync(join(kit, 'away'), '')
      /* Marked once; while the mark stands it is not written again (an antivirus scans every file written). */
      const marked = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000)
      utimesSync(join(kit, 'away'), marked, marked)
      const hooks = await plugin({ kit, env: env({ KEHIKOT_GUARD_WAIT: '20' }), guardEvery: 50 })
      const { input, output } = call('bun test')
      const began = Date.now()
      await hooks['tool.execute.before'](input, output)
      expect(Date.now() - began).toBeLessThan(1000)
      expect(statSync(join(kit, 'away')).mtimeMs).toBe(marked.getTime())
      const result = { title: 't', output: 'ok', metadata: {} }
      await hooks['tool.execute.after'](input, result)
      expect(result.output).toContain('ran without the guards')
      /* An old marker is no marker: the wait holds again. */
      const old = new Date(Date.now() - 6 * 60_000)
      utimesSync(join(kit, 'away'), old, old)
      const waited = await plugin({ kit, env: env({ KEHIKOT_GUARD_WAIT: '1' }), guardEvery: 100 })
      const again = call('bun test', 'call_2')
      const start = Date.now()
      await waited['tool.execute.before'](again.input, again.output)
      expect(Date.now() - start).toBeGreaterThanOrEqual(1000)
      /* Back: an answer clears it. */
      const back = await serve(() => 'module', dead)
      await hooks['tool.execute.before'](call('bun test', 'call_3').input, call('bun test', 'call_3').output)
      expect(back.asked).toHaveLength(1)
      expect(existsSync(join(kit, 'away'))).toBe(false)
    })

    test('the prompt path asks Kehikot’s stable address first too', async () => {
      const host = await serve(() => 204)
      const hooks = await plugin({ kit: kitAt({ origin: `http://127.0.0.1:${port}`, stable: `http://127.0.0.1:${host.port}/m/kehikot.opencode` }) })
      const output = { message: { id: 'msg_1' }, parts: [{ id: 'prt_1', type: 'text', text: 'hi' }] }
      await hooks['chat.message']({ sessionID: SESSION }, output)
      expect(host.asked[0]).toStartWith('/m/kehikot.opencode/api/context?event=SessionStart')
    })
  })

  test('an answer’s tokens, cost and model once per answer, with the window of the model asked', async () => {
    const hooks = await plugin()
    await hooks['chat.params']({ sessionID: SESSION, model: { limit: { context: 200000, output: 64000 } } }, {})
    const info = { id: 'msg_a', sessionID: SESSION, role: 'assistant', time: { created: 1, completed: 2 }, tokens: { input: 100, output: 20, reasoning: 3, cache: { read: 400, write: 5 } }, cost: 0.02, providerID: 'anthropic', modelID: 'claude-sonnet-5-5', summary: false }
    await hooks.event(ev('message.updated', { info }))
    await hooks.event(ev('message.updated', { info }))
    await hooks.event(ev('message.updated', { info: { ...info, id: 'msg_b', time: { created: 3 } } }))
    expect(heard.map((one) => one.url)).toEqual([`/api/state?event=Usage&session=${RUN}&thread=${SESSION}&input=100&output=20&reasoning=3&cacheRead=400&cacheWrite=5&cost=0.02&model=anthropic%2Fclaude-sonnet-5-5&window=200000&compactAt=168000`])
  })

  test('the tool `kehikot_here` posts this conversation’s own id, the person’s words and the run’s secret, and answers what the module says', async () => {
    const hooks = await plugin()
    expect(hooks.tool.kehikot_here.args).toEqual({ say: expect.objectContaining({ type: 'string' }) })
    const said = await hooks.tool.kehikot_here.execute({ say: 'own' }, { sessionID: SESSION })
    expect(said).toBe(`Kehikot: Assigned (${SESSION}, "own").\n`)
    const post = heard.find((one) => one.url.startsWith('/api/here'))!
    expect(post.ticket).toBe(SECRET)
    /* From a subagent, it is the conversation the subagent belongs to. */
    await hooks.event(ev('session.created', { info: { id: CHILD, parentID: SESSION, title: 'x (@general subagent)' } }))
    expect(await hooks.tool.kehikot_here.execute({ say: '' }, { sessionID: CHILD })).toContain(SESSION)
    /* A copy too old for a JSON-schema argument is given no tool. */
    expect((await plugin({ env: env({ KEHIKOT_OPENCODE_TOOLS: '' }) })).tool).toBeUndefined()
  })

  test('the one sentence for a conversation a restart cut off is sent once, through OpenCode’s own client, only when asked', async () => {
    const sent: unknown[] = []
    const client = { session: { promptAsync: async (asked: unknown) => void sent.push(asked) } }
    await plugin({ client, env: env({ KEHIKOT_OPENCODE_SAY: 'Kehikot restarted while you were working.', KEHIKOT_OPENCODE_SAY_TO: SESSION }) })
    while (!sent.length) await new Promise((done) => setTimeout(done, 5))
    expect(sent).toEqual([{ path: { id: SESSION }, body: { parts: [{ type: 'text', text: 'Kehikot restarted while you were working.' }] } }])
    sent.length = 0
    await plugin({ client })
    await new Promise((done) => setTimeout(done, 20))
    expect(sent).toEqual([])
  })

  test('every command the agent runs knows the conversation (for a skill written for Claude Code)', async () => {
    const hooks = await plugin()
    const output = { env: {} as Record<string, string> }
    await hooks['shell.env']({ cwd: '/x', sessionID: SESSION }, output)
    expect(output.env).toEqual({ KEHIKOT_OPENCODE_SESSION: SESSION })
  })

  test('with nobody listening, or no secret, it is silence: nothing thrown, nothing held up for long', async () => {
    const closed = createServer()
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done))
    const dead = (closed.address() as AddressInfo).port
    await new Promise((done) => closed.close(done))
    const hooks = await plugin({ env: env({ [TELL_ENV.port]: String(dead) }) })
    const began = Date.now()
    await hooks.event(ev('session.status', { sessionID: SESSION, status: { type: 'idle' } }))
    const output = { message: { id: 'msg_1' }, parts: [{ id: 'prt_1', type: 'text', text: 'hi' }] }
    await hooks['chat.message']({ sessionID: SESSION }, output)
    expect(Date.now() - began).toBeLessThan(3000)
    const quiet = await plugin({ env: env({ [TELL_ENV.secret]: 'not hex' }) })
    await quiet.event(ev('session.status', { sessionID: SESSION, status: { type: 'idle' } }))
    expect(words()).toEqual([])
    /* An id that is not one is never sent. */
    const strict = await plugin()
    await strict.event(ev('session.status', { sessionID: '../../etc', status: { type: 'idle' } }))
    expect(words()).toEqual([])
  })
})

describe('loaded by OpenCode from a session’s own folder (the stand-in, as a process)', () => {
  test('its doors, skills and plugin are found; a line is reported and told; an approval is "needs you"; a subagent is said', async () => {
    const was = servedOrigin()
    serveFrom(`http://127.0.0.1:${port}`)
    const kit = await sessionKit([{ module: 'kehikot.notes', name: 'notes', url: 'http://127.0.0.1:9/mcp?kehikot-place=x', transport: 'http' }], { base: scratch(), token: TOKEN, fetch: (async () => new Response('', { status: 404 })) as unknown as typeof fetch })
    serveFrom(was)
    const project = scratch()
    heard.length = 0
    const child = spawn(join(import.meta.dir, 'stand-in', 'opencode'), [], {
      cwd: project,
      env: { ...process.env, OPENCODE_CONFIG_DIR: kit.dir, ...env() },
    })
    let out = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.stderr.on('data', (chunk) => (out += chunk))
    const count = (what: string) => out.split(what).length - 1
    const until = async (what: string, times = 1) => {
      for (let i = 0; i < 400 && count(what) < times; i += 1) await new Promise((done) => setTimeout(done, 25))
      expect(count(what)).toBeGreaterThanOrEqual(times)
    }
    await until('plugins: 1')
    expect(out).toContain('doors: notes')
    expect(out).toContain('skills: kehikot-here')
    child.stdin.write('hello there\n')
    await until('(stand-in answer)')
    /* What the module answered reached the prompt, as a synthetic part. */
    expect(out).toContain('[told: Kehikot: told at SessionStart]')
    child.stdin.write('/ask\n')
    await until('Allow?')
    child.stdin.write('yes\n')
    await until('(stand-in answer)', 2)
    child.stdin.write('/task Audit the parser\n')
    await until('(subagent done)')
    child.stdin.write('/exit\n')
    await new Promise((done) => child.on('close', done))
    const said = words()
    expect(said.slice(0, 2)).toEqual(['SessionStart', 'UserPromptSubmit'])
    expect(said).toContain('PermissionRequest')
    expect(said).toContain('Stop')
    expect(said).toContain('Usage')
    expect(said).toContain('SubagentStop')
    expect(out).not.toContain('Error')
    removeKit(kit.dir)
  }, 20_000)
  test('a conversation it was opened on and left at its prompt is said Ready, from the stand-in’s own status list', async () => {
    const kit = await sessionKit([], { base: scratch(), token: TOKEN, fetch: (async () => new Response('', { status: 404 })) as unknown as typeof fetch })
    heard.length = 0
    const child = spawn(join(import.meta.dir, 'stand-in', 'opencode'), [], { cwd: scratch(), env: { ...process.env, OPENCODE_CONFIG_DIR: kit.dir, ...env({ KEHIKOT_OPENCODE_OPENED: SESSION }) } })
    let out = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    for (let i = 0; i < 200 && !words().includes('Ready'); i += 1) await new Promise((done) => setTimeout(done, 25))
    child.stdin.write('/exit\n')
    await new Promise((done) => child.on('close', done))
    expect(words()).toEqual(['Ready'])
    expect(out).not.toContain('Error')
    removeKit(kit.dir)
  }, 20_000)
})
