import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { HOST_CALLER, SERVICE_CALLER_HEADER, SERVICE_PASS_HEADER, placedGuardsSchema } from 'kehikot-module-protocol'
import { doorUrl, doorsFetch, mintLaunchSecret } from 'kehikot-module-protocol/serve'
import { AgentBench } from 'kehikot-module-protocol/testing'

import { BRING_PATH, FIND_PATH } from '../adopt.ts'
import { guard, type GuardNeeds } from '../context.ts'
import { freshToken, type SessionDoor } from '../doorConfig.ts'
import { BUILD, HOST_DOOR, MANIFEST, MOST_READ, TICKET, answer, ours, stream } from '../doors.ts'
import { here, type HereNeeds } from '../here.ts'
import { Runs, headless } from '../live.ts'
import { ID } from '../manifest.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, databaseFile, type Active, type Program } from '../program.ts'
import { assign, homeOf, readPlaces, tokenFor, type NamedPlace } from '../record.ts'
import { removeKit, sessionKit } from '../skills.ts'
// @ts-expect-error -- the plugin is plain JavaScript, as OpenCode loads it; it has no types.
import { KehikotPlugin } from '../plugin/opencode/kehikot.js'

/**
 * The world of the security scenarios (`@world:security`): the real module's doors as its server mounts them
 * (`serve.ts`: the protocol's doors over `answer`, and `HOST_DOOR` before them), its `/kehikot-here`, the folder it
 * writes for a session (`sessionKit`: its `opencode.json` and what the plugin reads) and the plugin it gives that
 * session (`plugin/opencode/kehikot.js`), whose `tool.execute.before` asks the module's guard as `POST /api/guard`
 * does; a stand-in Kehikot of the protocol's (`AgentBench`: a host on 127.0.0.1 that issues keys, mints passes and
 * answers messages only for what the module's record still places); and a temporary project that is a git
 * repository with a worktree beside it.
 *
 * A conversation is a row in OpenCode's session database (the scratch one `test/setup.ts` points the module at),
 * written as OpenCode writes it, so the module's own listing finds it. Conversations are named by title in the
 * sentences; this keeps which id and key each one is.
 */

const KEHIKKO = { key: 'k1a2b3c4' }
const MODULE_ORIGIN = 'http://127.0.0.1:8010'
const HOST_ORIGIN = 'http://127.0.0.1:4170'

/** The guard a module like Worktrees places on a kehikko (protocol 2.78.0): no edit in a main checkout. */
const WORKTREES_GUARD = (why: string) =>
  placedGuardsSchema.parse([{ module: 'kehikot.worktrees', name: 'Worktrees', guard: { id: 'main-checkout', tool: 'edit', match: { checkouts: ['main'] }, action: 'deny', why } }])

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' }
function git(cwd: string, ...args: string[]): void {
  const done = Bun.spawnSync(['git', ...args], { cwd, env: GIT_ENV })
  if (done.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr.toString()}`)
}

/** A module this world does not run answers nothing: no skills are read from one. */
const nothingThere = (async () => new Response('not here', { status: 404 })) as unknown as typeof fetch

export interface Said {
  status: number
  text: string
}

export class SecurityWorld {
  readonly project: string
  private readonly made: string[] = []
  private readonly kits: string[] = []
  private readonly undo: (() => unknown)[] = []
  private readonly ids = new Map<string, string>()
  private readonly keys = new Map<string, string>()
  private readonly running: Active[] = []
  private readonly program: Program
  private readonly runs: Runs
  private bench: AgentBench | null = null
  private secret: string | null = null
  private n = 0
  /** Every world has its own ids: the scratch database outlives a scenario. */
  private readonly tag = `s${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`
  /** What the last ask was answered. */
  said: Said | null = null
  /** The doors file the module wrote for a conversation. */
  doorsFile: string | null = null
  /** The guards Kehikot says are placed on the conversation's kehikko. */
  private guards: ReturnType<typeof WORKTREES_GUARD> = []
  /** The project's worktrees, by name. */
  private readonly worktrees = new Map<string, string>()
  /** The session folder the module wrote for a conversation it started, by title: what its plugin reads. */
  private readonly sessionFolders = new Map<string, string>()

  constructor() {
    this.project = this.dir('project')
    const running = this.running
    /* OpenCode that can be asked what runs (`ps`, the `--session` it was started on): what it lists is all `/kehikot-here` believes. */
    this.program = {
      ...PROGRAM,
      find: () => ({ file: '/fake/bin/opencode', looked: ['/fake/bin'], usual: [] }),
      supports: async () => ({ ok: true, missing: null, tells: true, lists: true, names: false, configures: true }),
      active: async () => ({ known: true, active: running }),
    }
    this.runs = new Runs({ program: this.program, spawn: () => { throw new Error('nothing is started here') }, screen: headless, every: null, watchEvery: null })
  }

  private dir(what: string): string {
    const one = realpathSync(mkdtempSync(join(tmpdir(), `kehikko-opencode-security-${what}-`)))
    this.made.push(one)
    return one
  }

  private place(space: string): NamedPlace {
    return { epic: space.toLowerCase(), parts: [], kehikko: KEHIKKO, kehikkoName: 'Development' }
  }

  private nextId(): string {
    this.n += 1
    return `ses_${this.tag}${String(this.n).padStart(4, '0')}`
  }

  /** A conversation of the project's, with its record in OpenCode's database: it has been spoken to. */
  private conversation(title: string): string {
    const id = this.nextId()
    this.ids.set(title, id)
    const file = databaseFile()
    mkdirSync(dirname(file), { recursive: true })
    const db = new Database(file) // kehikot-storage: allow the stand-in program's own database, under the run's temporary XDG_DATA_HOME (test/setup.ts)
    try {
      db.run('pragma busy_timeout = 5000')
      db.run(`create table if not exists session (id text primary key, project_id text not null, parent_id text, slug text not null, directory text not null, title text not null, version text not null, cost real not null default 0, time_created integer not null, time_updated integer not null, time_archived integer)`)
      db.run(`create table if not exists message (id text primary key, session_id text not null, time_created integer not null, time_updated integer not null, data text not null)`)
      db.run(`create table if not exists part (id text primary key, message_id text not null, session_id text not null, time_created integer not null, time_updated integer not null, data text not null)`)
      const at = Date.now() - (100 - this.n) * 60_000
      db.run('insert into session (id, project_id, slug, directory, title, version, time_created, time_updated) values (?, ?, ?, ?, ?, ?, ?, ?)', [id, 'global', `security-${this.n}`, this.project, title, '1.19.5', at, at])
    } finally {
      db.close()
    }
    return id
  }

  id(title: string): string {
    const id = this.ids.get(title)
    if (!id) throw new Error(`no conversation is called ${JSON.stringify(title)} here`)
    return id
  }

  /** The stand-in Kehikot, the only host the module can reach while the scenario runs. */
  private async host(): Promise<AgentBench> {
    if (this.bench) return this.bench
    const door = (method: string, path: string, query: URLSearchParams, body: Record<string, unknown> | null) => answer(method, path, query, body, null)
    this.bench = await AgentBench.open({ manifest: MANIFEST, door, project: this.project } as never)
    return this.bench
  }

  // ------------------------------------------------------------------ the launch key

  kehikotStartsWithKey(): void {
    this.secret = mintLaunchSecret()
    const had = process.env.KEHIKOT_LAUNCH_SECRET
    process.env.KEHIKOT_LAUNCH_SECRET = this.secret
    this.undo.push(() => {
      if (had === undefined) delete process.env.KEHIKOT_LAUNCH_SECRET
      else process.env.KEHIKOT_LAUNCH_SECRET = had
    })
  }

  /** A request to the module's server, mounted as `serve.ts` mounts it: the host's services first, then the doors. */
  private async server(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const before = await HOST_DOOR(request.clone(), { url } as never)
    if (before) return before
    const doors = doorsFetch({ manifest: MANIFEST, answer, stream, build: BUILD, page: { title: 'OpenCode', ticket: TICKET }, maxBodyBytes: MOST_READ, ours })
    return (await doors(request)) ?? new Response('not found', { status: 404 })
  }

  async asksForTools(withKey: boolean): Promise<void> {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(withKey && this.secret ? { authorization: `Bearer ${this.secret}` } : {}) }
    const response = await this.server(new Request(new URL('/mcp', MODULE_ORIGIN), { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) }))
    this.said = { status: response.status, text: await response.text() }
  }

  /** The doors Kehikot hands a conversation, as the module writes them into the session's own folder (`opencode.json`). */
  async writesDoors(): Promise<void> {
    const doors: SessionDoor[] = [{ module: 'kehikot.notes', name: 'notes', url: doorUrl(HOST_ORIGIN, 'kehikot.notes', 't'.repeat(22)), transport: 'http' }]
    const kit = await sessionKit(doors, { base: this.dir('config'), fetch: nothingThere, timeoutMs: 200 })
    this.kits.push(kit.dir)
    this.doorsFile = join(kit.dir, 'opencode.json')
  }

  /** Every door names the key for OpenCode to substitute from its environment (`{env:…}`), and the file holds no key. */
  doorsNameKey(): void {
    const text = readFileSync(this.doorsFile!, 'utf8')
    const written = JSON.parse(text) as { mcp?: Record<string, { headers?: Record<string, string> }> }
    const servers = Object.entries(written.mcp ?? {})
    if (!servers.length) throw new Error('the doors file names no door')
    for (const [name, server] of servers) {
      if (server.headers?.Authorization !== 'Bearer {env:KEHIKOT_LAUNCH_SECRET}') throw new Error(`the door ${name} does not name the launch key: ${JSON.stringify(server.headers ?? null)}`)
    }
    if (this.secret && text.includes(this.secret)) throw new Error('the doors file holds the launch key itself')
  }

  doorsOnlyThePersons(): void {
    const file = statSync(this.doorsFile!).mode & 0o777
    const folder = statSync(dirname(this.doorsFile!)).mode & 0o777
    if (file !== 0o600 || (folder & 0o077) !== 0) throw new Error(`the doors file is ${file.toString(8)} in a folder ${folder.toString(8)}, not 600 in a folder only the person can open`)
  }

  // ------------------------------------------------------------------ Kehikot's services: find and bring

  unplaced(title: string): void {
    this.conversation(title)
  }

  placedIn(title: string, space: string): void {
    const id = this.conversation(title)
    const written = assign(this.project, this.place(space), id, { own: true })
    if (!written.ok) throw new Error(written.error)
  }

  private async hostDoor(path: string, body: unknown, headers: Record<string, string>): Promise<void> {
    const url = new URL(path, MODULE_ORIGIN)
    const response = await HOST_DOOR(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), { url } as never)
    this.said = response ? { status: response.status, text: await response.text() } : { status: 404, text: '' }
  }

  /** `bring` through the module's door: `as` is who calls, and with what pass. */
  async brings(title: string, space: string, as: 'nobody' | 'another module' | 'an unminted pass' | 'Kehikot'): Promise<void> {
    const host = await this.host()
    const headers: Record<string, string> = {}
    if (as === 'another module') Object.assign(headers, { [SERVICE_CALLER_HEADER]: 'kehikot.queue', [SERVICE_PASS_HEADER]: host.host.mintPass() })
    if (as === 'an unminted pass') Object.assign(headers, { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: 'q'.repeat(40) })
    if (as === 'Kehikot') Object.assign(headers, { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: host.host.mintPass() })
    const to = { epic: space.toLowerCase(), parts: [], kehikko: KEHIKKO.key }
    await this.hostDoor(BRING_PATH, { project: this.project, session: this.id(title), to, from: null }, headers)
  }

  async finds(as: 'nobody' | 'Kehikot'): Promise<void> {
    const host = await this.host()
    const headers: Record<string, string> = as === 'Kehikot' ? { [SERVICE_CALLER_HEADER]: HOST_CALLER, [SERVICE_PASS_HEADER]: host.host.mintPass() } : {}
    await this.hostDoor(FIND_PATH, { project: this.project, refs: ['#9'] }, headers)
  }

  filedUnder(title: string): string | null {
    if (!existsSync(join(this.project, '.kehikot'))) return null
    const read = readPlaces(this.project)
    if (!read.ok) throw new Error(read.error)
    const home = homeOf(read.value, this.id(title))
    if (home === null) return null
    for (const space of ['Auth', 'Docs', 'Billing']) if (placeKey(this.place(space)) === home) return space
    return home
  }

  // ------------------------------------------------------------------ /kehikot-here

  private hereNeeds(holds: boolean): HereNeeds {
    return {
      program: this.program,
      showingIn: (path) => this.runs.showingIn(path),
      knownProjects: () => [this.project],
      hostHas: async (folder) => holds && folder === this.project,
      told: (path, assigned) => this.runs.told(path, assigned),
    }
  }

  /** A conversation id nothing has seen: OpenCode does not list it, and no project has its record. */
  stranger(title: string): void {
    this.ids.set(title, this.nextId())
  }

  /** The person has `space` on screen in an OpenCode container. */
  onScreen(space: string): void {
    const page = `page-${++this.n}-security`
    this.runs.feeds(page)
    this.runs.show(page, { projectPath: this.project, key: placeKey(this.place(space)), place: this.place(space), onScreen: true })
  }

  /** A conversation an `opencode` process was started on now, in the project's folder. */
  runsIn(title: string): void {
    const id = this.conversation(title)
    this.running.push({ session: id, kind: 'interactive', called: 'interactive', handle: null, pid: 4000 + this.n, cwd: this.project, startedAt: 1, name: title })
  }

  /**
   * `/kehikot-here` typed in it: what the plugin's `kehikot_here` posts to `/api/here`, without its run's secret (a
   * conversation this process holds no terminal of). `holds` is whether Kehikot holds the folder as a project.
   */
  async typesHere(title: string, holds = true): Promise<void> {
    this.said = { status: 200, text: await here(this.id(title), '', this.hereNeeds(holds)) }
  }

  // ------------------------------------------------------------------ messaging

  /** A conversation the module launched at the space: its key is on its own door's URL, and issued to Kehikot. */
  async launchedIn(title: string, space: string): Promise<void> {
    const host = await this.host()
    const id = this.conversation(title)
    const written = assign(this.project, this.place(space), id, { own: false })
    if (!written.ok) throw new Error(written.error)
    const token = tokenFor(this.project, id, freshToken)
    if (!token) throw new Error('no key was given')
    host.host.issued.set(token, { module: ID, project: this.project })
    this.keys.set(title, token)
  }

  /** `send_message` through its own door, giving `other`'s key as `placeToken`. */
  async sendsWithKeyOf(title: string, other: string): Promise<void> {
    const host = await this.host()
    await host.call(this.keys.get(title)!, 'send_message', { body: 'hello', placeToken: this.keys.get(other)! })
    this.said = { status: host.answer?.isError ? 400 : 200, text: host.answer?.text ?? '' }
  }

  sentAs(): string | null {
    const sends = this.bench?.host.asked.filter((one) => one.method === 'messages.send') ?? []
    const token = sends.at(-1)?.params.token
    for (const [title, key] of this.keys) if (key === token) return title
    return token === undefined ? null : String(token)
  }

  // ------------------------------------------------------------------ edit guards

  /** The project is a git repository on main, with a linked worktree beside it. */
  repository(worktree: string): void {
    git(this.project, 'init', '-q', '-b', 'main')
    git(this.project, 'commit', '-q', '--allow-empty', '-m', 'start')
    const folder = join(this.dir('worktrees'), worktree)
    git(this.project, 'worktree', 'add', '-q', '-b', worktree, folder)
    this.worktrees.set(worktree, realpathSync(folder))
  }

  guardedBy(why: string): void {
    this.guards = WORKTREES_GUARD(why)
  }

  /** A conversation the module started at the space: its token, and the session folder the module writes for it (`sessionKit`). */
  async startedIn(title: string, space: string): Promise<void> {
    const id = this.conversation(title)
    const written = assign(this.project, this.place(space), id, { own: true })
    if (!written.ok) throw new Error(written.error)
    const token = tokenFor(this.project, id, freshToken)
    if (!token) throw new Error('no token was given')
    this.keys.set(title, token)
    const kit = await sessionKit([], { base: this.dir('config'), fetch: nothingThere, timeoutMs: 200, token })
    this.kits.push(kit.dir)
    this.sessionFolders.set(title, kit.dir)
  }

  /** Where a file is: in the main checkout, in a worktree, or outside any checkout. */
  private fileIn(where: string, file: string): string {
    if (where === 'the main checkout') return join(this.project, file)
    if (where === 'outside any checkout') return join(this.dir('scratch'), file)
    const worktree = this.worktrees.get(where.replace(/^the worktree /, '').replace(/^"|"$/g, ''))
    if (!worktree) throw new Error(`no ${where} here`)
    return join(worktree, file)
  }

  /** The module's guard door, as `POST /api/guard` in doors.ts answers the plugin: `guard` in context.ts, 503 / 200 / 204. */
  private guardDoor(title: string): typeof fetch {
    const token = this.keys.get(title)!
    const needs: GuardNeeds = {
      program: this.program,
      startedOf: (asked) => (asked === token ? { projectPath: this.project, projectId: null, place: this.place('Auth') } : null),
      host: async () => ({ doors: [], modules: [], absent: [], everywhere: null, messages: null, messagesMore: 0, guards: this.guards }),
      keptGuards: () => null,
      keepGuards: () => {},
    }
    return (async (address: string, init: { headers?: Record<string, string>; body?: string } = {}) => {
      const url = new URL(address)
      if (url.pathname !== '/api/guard') return new Response('not here', { status: 404 })
      const said = await guard(
        { session: (url.searchParams.get('session') ?? '').slice(0, 64), token: init.headers?.['x-module-ticket'] ?? null, call: init.body ? JSON.parse(init.body) : null, direct: url.searchParams.get('direct') === '1', posting: { sure: url.searchParams.get('posts') === '1' } },
        needs,
      )
      if (said === 'unknown') return Response.json({ ok: false, error: 'Kehikot is not answering yet; ask again in a moment.' }, { status: 503 })
      return said ? Response.json(said) : new Response(null, { status: 204 })
    }) as unknown as typeof fetch
  }

  /** One of OpenCode's file tools, through the session's plugin: its `tool.execute.before`, as OpenCode calls it before the tool runs. */
  async edits(title: string, tool: string, file: string, where: string, relative = false): Promise<void> {
    const path = this.fileIn(where, file)
    const directory = relative ? path.slice(0, -file.length - 1) : this.project
    const target = relative ? file : path
    const args: Record<string, unknown> =
      tool === 'patch' ? { patchText: `*** Begin Patch\n*** Update File: ${target}\n@@\n-a\n+b\n*** End Patch` } : tool === 'write' ? { filePath: target, content: 'x' } : { filePath: target, oldString: 'a', newString: 'b' }
    const plugin = await KehikotPlugin({ client: {}, directory }, { env: { KEHIKOT_GUARD_WAIT: '0' }, kit: join(this.sessionFolders.get(title)!, 'kehikot'), fetch: this.guardDoor(title), sayAfter: 0, readyAfter: 0, guardEvery: 10 })
    const output = { args }
    try {
      await plugin['tool.execute.before']({ tool, sessionID: this.id(title), callID: `call-${++this.n}` }, output)
      this.said = { status: 200, text: JSON.stringify(output.args) }
    } catch (error) {
      this.said = { status: 403, text: error instanceof Error ? error.message : String(error) }
    }
  }

  async end(): Promise<void> {
    await this.bench?.close()
    for (const one of this.undo.reverse()) await one()
    for (const one of this.kits) removeKit(one)
    for (const one of this.made) rmSync(one, { recursive: true, force: true })
  }
}
