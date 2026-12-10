import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Runs, headless, type Opening, type Pty } from '../live.ts'
import { PROGRAM, type Able, type Program } from '../program.ts'
import { born, readPlaces, readSettings, writeSettings, type NamedPlace } from '../record.ts'
import { DEFAULTS, RISKY_COMMANDS, SETTINGS, SPACE_RUN_YOURS, settingIssue, settingsOf, spaceRunRule } from '../settings.ts'
import { SPACE_RUN_FILE, removeKit } from '../skills.ts'
// @ts-expect-error: the plugin is plain JavaScript, as OpenCode loads it.
import { KehikotPlugin } from '../plugin/opencode/kehikot.js'

/**
 * "Permission mode for runs that spaces start": a conversation Kehikot starts for a space (`startTask`) is given the
 * person's choice in its own folder (`kehikot/space-run.json`), at every start and resume; its plugin answers "once"
 * the questions that choice lets through, through OpenCode's own reply, and never a risky command's. Nothing here runs
 * OpenCode: the runs use a stand-in pty, and the plugin is called the way OpenCode calls one.
 */

const made: string[] = []
const scratch = (name: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `kehikko-opencode-space-run-${name}-`)))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) removeKit(dir)
})

const A = 'ses_11111111111141118111111111111111'
const B = 'ses_22222222222242228222222222222222'
const HERE: NamedPlace = { epic: 'thesis', parts: ['methods'], kehikko: { key: 'k1a2b3c4' } }

class FakePty implements Pty {
  pid = 0
  constructor(readonly file: string, readonly args: string[], readonly options: { cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv }) {}
  onData() {}
  onExit() {}
  write() {}
  resize() {}
  kill() {}
}

/** A module whose program loads its plugin from the session's own folder (or not), and what each run was given. */
function world(able: Partial<Able> = {}) {
  const logged: string[] = []
  /** What each run's own folder said of the space-run choice when it was started: null for no file. */
  const given: { args: string[]; spaceRun: { mode: string; approve: string[]; risky: string[] } | null }[] = []
  const held = new Set<string>()
  const program: Program = {
    ...PROGRAM,
    find: () => ({ file: '/fake/bin/opencode', looked: ['/fake/bin'], usual: [] }),
    supports: async () => ({ ok: true, missing: null, tells: true, lists: true, names: false, configures: true, plugins: true, reads: true, ...able }),
    active: async () => ({ known: true, active: [] }),
    newId: () => B,
    settled: async (_projectPath, id) => (held.has(id) ? id : null),
    topOf: async (_projectPath, id) => (held.has(id) ? { id } : null),
    sessions: async () => [...held].map((id) => ({ id, label: '', lastActive: 1 })),
    environment: () => ({ PATH: '/bin' }),
  }
  const runs = new Runs({
    program,
    host: null,
    heldWait: 0,
    port: () => 8130,
    every: null,
    watchEvery: null,
    taskWait: 0,
    log: (line) => logged.push(line),
    doors: async () => null,
    place: async () => null,
    fetch: (async () => new Response('', { status: 404 })) as unknown as typeof globalThis.fetch,
    configBase: scratch('kits'),
    screen: headless,
    spawn: (file, args, opts) => {
      const kit = opts.env.OPENCODE_CONFIG_DIR
      const file2 = kit ? join(kit, SPACE_RUN_FILE) : null
      given.push({ args, spaceRun: file2 && existsSync(file2) ? JSON.parse(readFileSync(file2, 'utf8')) : null })
      return new FakePty(file, args, opts)
    },
  })
  return { runs, logged, given, held }
}

const opening = (projectPath: string, session: string | null): Extract<Opening, { what: 'session' }> => ({ what: 'session', projectPath, place: HERE, session, cols: 100, rows: 30 })

describe('the setting', () => {
  test('is the person’s, after the approvals; auto by default; offers auto, edits and their own default, never one that allows everything', () => {
    const field = SETTINGS.find((one) => one.key === 'spaceRunMode')!
    expect(field).toMatchObject({ label: 'Permission mode for runs that spaces start', type: 'choice', default: 'auto', personOnly: true })
    expect(field.choices?.map((one) => one.value)).toEqual(['auto', 'edits', SPACE_RUN_YOURS])
    expect(SETTINGS.map((one) => one.key).indexOf('spaceRunMode')).toBe(SETTINGS.map((one) => one.key).indexOf('approvals') + 1)
    expect(DEFAULTS.spaceRunMode).toBe('auto')
    for (const wide of ['allow', 'bypass', 'yolo', 'dangerously-skip-permissions']) expect(settingIssue('spaceRunMode', wide)).not.toBeNull()
  })

  test('a hand-edited file naming anything else reads as the default, and the person’s choice round-trips', () => {
    expect(settingsOf({ spaceRunMode: 'allow' }).spaceRunMode).toBe('auto')
    expect(settingsOf({ spaceRunMode: 'bypass' }).spaceRunMode).toBe('auto')
    const dir = scratch('settings')
    expect(readSettings(dir).spaceRunMode).toBe('auto')
    writeSettings(dir, { spaceRunMode: SPACE_RUN_YOURS })
    expect(readSettings(dir).spaceRunMode).toBe(SPACE_RUN_YOURS)
  })

  test('auto answers edits and commands but the risky ones; edits only edits; the person’s own default and anything else nothing', () => {
    expect(spaceRunRule('auto')).toEqual({ mode: 'auto', approve: ['edit', 'bash'], risky: [...RISKY_COMMANDS] })
    expect(spaceRunRule('edits')).toEqual({ mode: 'edits', approve: ['edit'], risky: [] })
    expect(spaceRunRule(SPACE_RUN_YOURS)).toBeNull()
    expect(spaceRunRule('allow')).toBeNull()
  })

  test('the risky commands: destroying work or history, acting in the world, more rights; ordinary work is not', () => {
    const risky = (command: string) => RISKY_COMMANDS.some((one) => new RegExp(one).test(command))
    for (const command of [
      'sudo rm x',
      'rm -rf node_modules',
      'rm -fr build',
      'rm -r -f build',
      'rm --recursive --force build',
      'git push --force origin main',
      'git push -f',
      'git push --force-with-lease',
      'git push origin +main',
      'git push origin --delete feature',
      'git reset --hard HEAD~1',
      'git clean -fdx',
      'git branch -D old',
      'git checkout -- .',
      'gh pr merge 12',
      'glab mr merge 3',
      'gh repo delete me/x',
      'npm publish',
      'bun publish',
      'chmod -R 777 .',
      'kill 1234',
      'pkill -f vite',
      'diskutil eraseDisk x',
    ])
      expect([command, risky(command)]).toEqual([command, true])
    for (const command of ['git status', 'git push origin feature', 'git push -u origin space-run-mode', 'git commit -m x', 'rm notes.txt', 'rm -r build', 'bun test', 'ls -la', 'gh pr create --fill', 'git branch -d merged', 'git checkout main', 'grep -rf x .'])
      expect([command, risky(command)]).toEqual([command, false])
  })
})

describe('which runs get it', () => {
  test('a conversation Kehikot starts for a space: the person’s choice, in its own folder; recorded as such', async () => {
    const dir = scratch('project')
    const w = world()
    await w.runs.startTask(dir, HERE, 'Do the thing', 'Thing')
    expect(w.given).toHaveLength(1)
    expect(w.given[0]!.spaceRun).toEqual({ mode: 'auto', approve: ['edit', 'bash'], risky: [...RISKY_COMMANDS] })
    /* Nothing on the command line: no --auto, ever. */
    expect(w.given[0]!.args).not.toContain('--auto')
    expect(w.given[0]!.args.join(' ')).not.toMatch(/auto|yolo|skip-permissions/)
    /* Once the program holds it, the record says it was started for a space. */
    w.held.add(B)
    await w.runs.settle(w.runs.sessions()[0]!)
    const read = readPlaces(dir)
    expect(read.ok && read.value.sessions[B]?.task).toBe(true)
    w.runs.endAll()
  })

  test('edits only, and the person’s own default (nothing written)', async () => {
    const dir = scratch('project')
    writeSettings(dir, { spaceRunMode: 'edits' })
    const w = world()
    await w.runs.startTask(dir, HERE, 'Do the thing', 'Thing')
    expect(w.given[0]!.spaceRun).toEqual({ mode: 'edits', approve: ['edit'], risky: [] })
    w.runs.endAll()
    writeSettings(dir, { spaceRunMode: SPACE_RUN_YOURS })
    const yours = world()
    await yours.runs.startTask(dir, HERE, 'Do the thing', 'Thing')
    expect(yours.given[0]!.spaceRun).toBeNull()
    yours.runs.endAll()
  })

  test('a conversation the person opens never gets it', async () => {
    const dir = scratch('project')
    const w = world()
    await w.runs.open(opening(dir, null), { output() {}, say() {}, close() {} })
    expect(w.given).toHaveLength(1)
    expect(w.given[0]!.spaceRun).toBeNull()
    w.runs.endAll()
  })

  test('a run that only reads stays read-only: no answers, whatever the choice', async () => {
    const dir = scratch('project')
    const w = world()
    await w.runs.startTask(dir, HERE, 'Look only', 'Look', undefined, undefined, true)
    expect(w.given).toHaveLength(1)
    expect(w.given[0]!.spaceRun).toBeNull()
    expect(w.given[0]!.args).toContain('plan')
    w.runs.endAll()
  })

  test('resumed: one recorded as started for a space gets it again, one the person opened does not', async () => {
    const dir = scratch('project')
    born(dir, HERE, A, null, { label: 'space run', task: true })
    born(dir, HERE, B, null, { label: 'theirs' })
    const w = world()
    w.held.add(A)
    w.held.add(B)
    await w.runs.open(opening(dir, A), { output() {}, say() {}, close() {} })
    await w.runs.open(opening(dir, B), { output() {}, say() {}, close() {} })
    expect(w.given.map((one) => one.spaceRun?.mode ?? null)).toEqual(['auto', null])
    w.runs.endAll()
  })

  test('a copy that loads no plugin from the session’s folder: nothing applied, and said in the log', async () => {
    const dir = scratch('project')
    const w = world({ tells: false })
    await w.runs.startTask(dir, HERE, 'Do the thing', 'Thing')
    expect(w.given[0]!.spaceRun).toBeNull()
    expect(w.logged.some((line) => line.includes('a run for a space asks as your OpenCode config says'))).toBe(true)
    w.runs.endAll()
  })
})

describe('the plugin of a run for a space', () => {
  const SESSION = 'ses_0a1b2c3d4e5f6a7b8c9d0e1f2a'
  const SECRET = 'ab'.repeat(24)

  /** The session's `kehikot/` folder, with the choice written as `sessionKit` writes it (or not). */
  function kitOf(spaceRun: unknown): string {
    const dir = scratch('kit')
    mkdirSync(join(dir, 'kehikot'))
    if (spaceRun !== undefined) writeFileSync(join(dir, SPACE_RUN_FILE), typeof spaceRun === 'string' ? spaceRun : JSON.stringify(spaceRun))
    return join(dir, 'kehikot')
  }

  /** The plugin, with OpenCode's client answering a permission reply as `answer` says, and every word it said. */
  async function plugin(spaceRun: unknown, answer: 'ok' | 'error' | 'throws' | 'absent' = 'ok') {
    const replied: { path: { id: string; permissionID: string }; body: { response: string } }[] = []
    const said: string[] = []
    const client =
      answer === 'absent'
        ? {}
        : {
            postSessionIdPermissionsPermissionId: async (options: (typeof replied)[number]) => {
              replied.push(options)
              if (answer === 'throws') throw new Error('gone')
              return answer === 'error' ? { error: { name: 'NotFound' } } : { data: true }
            },
          }
    const send = async (url: string) => {
      said.push(new URL(url).searchParams.get('event') ?? '')
      return new Response(null, { status: 204 })
    }
    const hooks = await KehikotPlugin({ client }, { env: { KEHIKOT_TELL_PORT: '8130', KEHIKOT_TELL_SECRET: SECRET, KEHIKOT_TELL_SESSION: 'ses_kehikot0123456789abcdef01234567' }, kit: kitOf(spaceRun), fetch: send, sayAfter: 0, readyAfter: 0 })
    const asks = (properties: Record<string, unknown>) => hooks.event({ event: { id: 'evt', type: 'permission.asked', properties: { sessionID: SESSION, ...properties } } })
    return { asks, replied, said }
  }

  const AUTO = spaceRunRule('auto')

  test('an ordinary command and an edit are answered once, through OpenCode’s own reply; nobody is said to wait', async () => {
    const p = await plugin(AUTO)
    await p.asks({ id: 'per_1', permission: 'bash', patterns: ['git status', 'bun test'] })
    await p.asks({ id: 'per_2', permission: 'edit', patterns: ['src/a.ts'] })
    expect(p.replied).toEqual([
      { path: { id: SESSION, permissionID: 'per_1' }, body: { response: 'once' } },
      { path: { id: SESSION, permissionID: 'per_2' }, body: { response: 'once' } },
    ])
    expect(p.said).toEqual([])
  })

  test('a risky command, even one of several, a folder outside the project, a loop or a fetch stay the person’s question', async () => {
    const p = await plugin(AUTO)
    await p.asks({ id: 'per_1', permission: 'bash', patterns: ['git add -A', 'git push --force origin main'] })
    await p.asks({ id: 'per_2', permission: 'external_directory', patterns: ['/Users/someone/elsewhere/*'] })
    await p.asks({ id: 'per_3', permission: 'doom_loop', patterns: ['bash'] })
    await p.asks({ id: 'per_4', permission: 'webfetch', patterns: ['https://example.com'] })
    expect(p.replied).toEqual([])
    expect(p.said).toEqual(['PermissionRequest'])
  })

  test('edits only: an edit is answered, a command is not', async () => {
    const p = await plugin(spaceRunRule('edits'))
    await p.asks({ id: 'per_1', permission: 'edit', patterns: ['a.md'] })
    await p.asks({ id: 'per_2', permission: 'bash', patterns: ['ls'] })
    expect(p.replied.map((one) => one.path.permissionID)).toEqual(['per_1'])
    expect(p.said).toEqual(['PermissionRequest'])
  })

  test('an older copy’s question (`permission.updated`: type, pattern) is read the same way', async () => {
    const p = await plugin(AUTO)
    await p.asks({ id: 'per_1', type: 'bash', pattern: 'git status' })
    await p.asks({ id: 'per_2', type: 'bash', pattern: ['sudo ls'] })
    expect(p.replied.map((one) => one.path.permissionID)).toEqual(['per_1'])
  })

  test('without the file — a conversation the person opened, or their own default — nothing is answered', async () => {
    const p = await plugin(undefined)
    await p.asks({ id: 'per_1', permission: 'bash', patterns: ['git status'] })
    expect(p.replied).toEqual([])
    expect(p.said).toEqual(['PermissionRequest'])
  })

  test('a file that is not the module’s, or a pattern that does not compile: nothing is answered', async () => {
    for (const broken of ['not json', JSON.stringify({ approve: 'bash', risky: [] }), JSON.stringify({ approve: ['bash'], risky: ['('] }), JSON.stringify({ approve: [], risky: [] })]) {
      const p = await plugin(broken)
      await p.asks({ id: 'per_1', permission: 'bash', patterns: ['git status'] })
      expect([broken, p.replied.length]).toEqual([broken, 0])
    }
  })

  test('OpenCode not taking the answer, or a client with no reply: the question stays, and is said', async () => {
    for (const answer of ['error', 'throws', 'absent'] as const) {
      const p = await plugin(AUTO, answer)
      await p.asks({ id: 'per_1', permission: 'bash', patterns: ['git status'] })
      expect([answer, p.said]).toEqual([answer, ['PermissionRequest']])
    }
  })

  test('a question with no id or no patterns is not answered', async () => {
    const p = await plugin(AUTO)
    await p.asks({ permission: 'bash', patterns: ['git status'] })
    await p.asks({ id: 'per_2', permission: 'bash', patterns: [] })
    expect(p.replied).toEqual([])
  })
})
