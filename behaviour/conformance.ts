import { afterAll, beforeAll } from 'bun:test'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { agentConformanceSteps } from 'kehikot-module-protocol/testing'

import { HOST_DOOR, answer } from '../doors.ts'
import { START_PATH } from '../adopt.ts'
import { freshToken } from '../doorConfig.ts'
import { here, type HereNeeds } from '../here.ts'
import { Runs, deliveryOf, headless, theRuns } from '../live.ts'
import { ID, MANIFEST } from '../manifest.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, type Active, type Program } from '../program.ts'
import { assign, tokenFor } from '../record.ts'

/**
 * The shared agent-module conformance (protocol 2.96.0): messaging is the host's, and this module
 * proves which conversation is calling, delivers, and places a conversation started outside Kehikot
 * (`/kehikot-here`) with a key it can message with.
 */

const made: string[] = []
const dir = () => {
  const one = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-opencode-conformance-')))
  made.push(one)
  return one
}

/** This module's own doors on a port the system gave: where a session's program says, through its plugin, that it took its task. */
let server: Server


/**
 * Protocol 2.99.0, the END-TO-END proof of `agent.tasks` with no fake provider on this module's side:
 * the host's request goes through this module's real door (the vouch round trip to the stand-in host,
 * the body, the start), the real `Runs` and the real program.ts, which runs the stand-in opencode
 * (test/stand-in) taking 20 s to boot. `start` must answer within a second, accepting; a stand-in that
 * fails must reach the host as `tasks.report` failed, with why; one that boots as started.
 */
/** Every run of the stand-in that held a conversation, its arguments (protocol 2.126.0). */
const RUNS = join(dir(), 'runs')
type Ran = { argv: string[]; config: { permission?: Record<string, unknown>; agent?: Record<string, { permission?: Record<string, unknown> }> } | null }
const runLines = (): Ran[] => (existsSync(RUNS) ? readFileSync(RUNS, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Ran) : [])

/** Held to reading, by OpenCode's own measure: the plan agent, and edit and bash denied in its folder, for its agents too. */
function heldToReading(ran: Ran): boolean {
  const at = ran.argv.findLastIndex((one) => one === '--agent')
  const denies = (permission: Record<string, unknown> | undefined) => permission?.edit === 'deny' && permission?.bash === 'deny'
  return at >= 0 && ran.argv[at + 1] === 'plan' && ran.argv.filter((one) => one === '--agent').length === 1 && denies(ran.config?.permission) && ['plan', 'build', 'general'].every((name) => denies(ran.config?.agent?.[name]?.permission))
}

/** Where each of those runs was (protocol 2.117.0): its working folder and the GIT_CEILING_DIRECTORIES it saw. */
const WHERE = join(dir(), 'where')
const ran = () => (existsSync(WHERE) ? readFileSync(WHERE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { cwd: string; ceiling: string | null }) : [])

/** git in the test project only: no config of the person's, a test's own name. */
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' }
function git(cwd: string, ...args: string[]): void {
  const done = Bun.spawnSync(['git', ...args], { cwd, env: GIT_ENV })
  if (done.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr.toString()}`)
}

/** The run of each conversation resumed here, as it was when last running. */
const lastRun = new Map<string, ReturnType<ReturnType<typeof theRuns>['find']> & object>()

/** Run the program again for a conversation this module started: its run ended first, as when the person closes and opens it. */
async function resumed(conversation: string): Promise<{ ok: true } | { ok: false; why: string }> {
  const live = theRuns()
  /* Kept from the first ask: asked again once its run is gone, as the person's page still knows it. */
  const found = live.find(conversation)
  if (found && !found.ended) lastRun.set(conversation, found)
  const run = lastRun.get(conversation)
  if (!run) return { ok: false, why: 'This module runs no such conversation.' }
  const { projectPath } = run
  const place = run.at ?? run.place ?? { epic: null, parts: [], kehikko: null }
  const id = run.settled ?? conversation
  live.end(run.id)
  await Bun.sleep(500)
  const again = await (live as unknown as { start(path: string, id: string, asked: unknown): Promise<{ code?: number; why?: string }> }).start(projectPath, id, { what: 'session', projectPath, place, session: id, unwatched: true, cols: 80, rows: 24 })
  return 'code' in again ? { ok: false, why: again.why ?? 'it would not resume' } : { ok: true }
}

function standIn(behaviour: { bootMs: number; fails?: boolean }): () => void {
  const bin = dir()
  for (const name of ['opencode', 'opencode.ts']) {
    copyFileSync(join(import.meta.dir, '..', 'test', 'stand-in', name), join(bin, name))
    chmodSync(join(bin, name), 0o755)
  }
  const had = { PATH: process.env.PATH, STANDIN_BOOT_MS: process.env.STANDIN_BOOT_MS, STANDIN_BOOT_FAILS: process.env.STANDIN_BOOT_FAILS, STANDIN_RUNS: process.env.STANDIN_RUNS, STANDIN_WHERE: process.env.STANDIN_WHERE }
  process.env.PATH = `${bin}${delimiter}${process.env.PATH ?? ''}`
  process.env.STANDIN_RUNS = RUNS
  process.env.STANDIN_WHERE = WHERE
  process.env.STANDIN_BOOT_MS = String(behaviour.bootMs)
  if (behaviour.fails) process.env.STANDIN_BOOT_FAILS = '1'
  else delete process.env.STANDIN_BOOT_FAILS
  return () => {
    for (const [name, value] of Object.entries(had)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    for (const run of theRuns().sessions()) theRuns().end(run.id)
  }
}

/** A request from the host to `start`, through this module's real door. */
async function startThroughTheDoor(body: unknown, headers: Record<string, string>): Promise<{ status: number; body: unknown }> {
  const url = new URL(`http://127.0.0.1:1${START_PATH}`)
  const request = new Request(url, { method: 'POST', headers, body: JSON.stringify(body) })
  const said = await HOST_DOOR(request, { url } as never)
  if (!said) return { status: 404, body: null }
  return { status: said.status, body: await said.json().catch(() => null) }
}

const OUTSIDE = 'ses_44444444444444444444444444444444'
const LAUNCHED = 'ses_55555555555555555555555555555555'
const WRITING = { epic: 'thesis', parts: [], kehikko: { key: 'k1a2b3c4' }, kehikkoName: 'writing' }

/**
 * The shared conformance's steps (`agent-conformance.feature`, protocol 2.200.0), with the options this module's
 * conformance test passed `expectAgentConformance`. Nothing is made until the first scenario needs it.
 */
export const conformanceSteps = agentConformanceSteps(async () => {
  const project = dir()
  /* A repository, for the worktrees a task is sent to (protocol 2.117.0). */
  git(project, 'init', '-q', '-b', 'main')
  git(project, 'commit', '-q', '--allow-empty', '-m', 'start')
  let worktrees = 0
  const running: Active[] = [{ session: OUTSIDE, kind: 'interactive', called: 'interactive', handle: null, pid: 4242, cwd: project, startedAt: 1, name: '' }]
  const program: Program = {
    ...PROGRAM,
    find: () => ({ file: '/fake/bin/claude', looked: ['/fake/bin'], usual: [] }),
    supports: async () => ({ ok: true, missing: null, tells: false, lists: true, names: false, configures: false, plugins: false }),
    active: async () => ({ known: true, active: running }),
  }
  const runs = new Runs({ program, spawn: () => { throw new Error('nothing is started here') }, screen: headless, every: null, watchEvery: null })
  runs.feeds('page-conformance')
  runs.show('page-conformance', { projectPath: project, key: placeKey(WRITING), place: WRITING, onScreen: true })
  const needs: HereNeeds = {
    program,
    showingIn: (path) => runs.showingIn(path),
    knownProjects: () => [project],
    hostHas: async (folder) => folder === project,
    told: (path, assigned) => runs.told(path, assigned),
  }
  return {
    manifest: MANIFEST,
    door: (method, path, query, body) => answer(method, path, query, body, null),
    project,
    adopt: async () => ({ said: await here(OUTSIDE, '', needs), conversation: OUTSIDE }),
    launched: async (host) => {
      const placed = assign(project, { ...WRITING, epic: 'launched' }, LAUNCHED, { own: false })
      if (!placed.ok) throw new Error(placed.error)
      const token = tokenFor(project, LAUNCHED, freshToken)!
      host.issued.set(token, { module: ID, project })
      return { token }
    },
    /* An idle module asks the host nothing on a clock (protocol 2.103.0): the module's own delivery loop, on its own
       timer, with one own idle session and no message waiting; after its first look, the host is asked no more. */
    idle: async (host) => {
      const id = '66666666-6666-4666-8666-666666666666'
      const placed = assign(project, { ...WRITING, epic: 'idle' }, id, { own: false })
      if (!placed.ok) throw new Error(placed.error)
      const token = tokenFor(project, id, freshToken)!
      host.issued.set(token, { module: ID, project })
      const delivery = deliveryOf(runs, () => {}, () => [{ key: id, token, own: true, state: 'idle', wake: true, act: false }])
      await delivery.look()
      delivery.start()
      return () => delivery.stop()
    },
    tasks: {
      start: startThroughTheDoor,
      program: async (behaviour) => standIn(behaviour),
      /* Protocol 2.126.0: a conversation that only reads is run held to reading by the program's own setting, started or resumed. */
      prepare: { held: () => runLines().map(heldToReading), resume: resumed },
      /* Protocol 2.117.0: run in the worktree it is sent, with git kept there, started and resumed. */
      folder: {
        worktree: async (where) => {
          worktrees += 1
          const branch = `space-${worktrees}`
          const folder = where === 'inside' ? join(project, `wt-${worktrees}`) : join(dir(), `wt-${worktrees}`)
          git(project, 'worktree', 'add', '-q', '-b', branch, folder)
          const real = realpathSync(folder)
          /* Asked more than once (and after the folder is put back empty): its files go, and git forgets it. */
          const remove = () => {
            rmSync(real, { recursive: true, force: true })
            git(project, 'worktree', 'prune')
          }
          return { folder: real, branch, remove }
        },
        ran,
        resume: resumed,
      },
    },
  }
})

/** What the conformance's run needs around it: the folders it made go, and this module's doors on a port (when it has any). */
export function conformanceHooks(): void {
  afterAll(() => {
    for (const one of made) rmSync(one, { recursive: true, force: true })
  })
  beforeAll(async () => {
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      request.resume()
      void answer(request.method ?? 'GET', url.pathname, url.searchParams, null, String(request.headers['x-module-ticket'] ?? '')).then((reply) => response.writeHead(reply?.status ?? 404).end())
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const { port } = server.address() as AddressInfo
    theRuns().port = () => port
  })
  afterAll(() => {
    theRuns().port = () => null
    server.close()
  })
}
