import { SecurityFixtureWorld, sessionDoor } from 'kehikot-agent-kit/behaviour/security-steps'
import { fixtureModule } from './repositories.ts'
import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { doorUrl, doorsFetch, mintLaunchSecret } from 'kehikot-module-protocol/serve'
import { AgentBench } from 'kehikot-module-protocol/testing'

import { BRING_PATH, FIND_PATH } from '../adopt.ts'
import { guard, type GuardNeeds } from '../context.ts'
import { type SessionDoor } from '../doorConfig.ts'
import { BUILD, HOST_DOOR, MANIFEST, MOST_READ, TICKET, answer, ours, stream } from '../doors.ts'
import { here } from '../here.ts'
import { Runs, headless } from '../live.ts'
import { ID } from '../manifest.ts'
import { PROGRAM, databaseFile, type Active, type Program } from '../program.ts'
import { assign, homeOf, readPlaces } from '../record.ts'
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

/** A module this world does not run answers nothing: no skills are read from one. */
const nothingThere = (async () => new Response('not here', { status: 404 })) as unknown as typeof fetch

export class SecurityWorld extends SecurityFixtureWorld {
  private readonly kits: string[] = []
  protected readonly running: Active[] = []
  private readonly program: Program
  protected readonly runs: Runs
  /** Every world has its own ids: the scratch database outlives a scenario. */
  private readonly tag = `s${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`
  /** The doors file the module wrote for a conversation. */
  doorsFile: string | null = null

  /** The session folder the module wrote for a conversation it started, by title: what its plugin reads. */
  private readonly sessionFolders = new Map<string, string>()

  constructor() {
    super({
      folders: fixtureModule.folders('security'),
      before: (request, url) => HOST_DOOR(request, { url } as never),
      here: (id, holds) => here(id, '', this.placement(holds, this.program, this.runs)),
      doorsFetch, routes: { stream, build: BUILD, page: { title: 'OpenCode', ticket: TICKET }, maxBodyBytes: MOST_READ, ours },
      ...fixtureModule.security, guardModule: 'kehikot.worktrees', otherModule: 'kehikot.queue',
      bench: AgentBench, manifest: MANIFEST, answer,
      module: ID, origin: MODULE_ORIGIN, kehikko: KEHIKKO, env: process.env, secretName: 'KEHIKOT_LAUNCH_SECRET',
      mintLaunchSecret, join, assign,
    })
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

  private nextId(): string {
    this.n += 1
    return `ses_${this.tag}${String(this.n).padStart(4, '0')}`
  }

  /** A conversation of the project's, with its record in OpenCode's database: it has been spoken to. */
  protected conversation(title: string): string {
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

  // ------------------------------------------------------------------ the launch key


  /** The doors Kehikot hands a conversation, as the module writes them into the session's own folder (`opencode.json`). */
  async writesDoors(): Promise<void> {
    const doors: SessionDoor[] = [sessionDoor('kehikot.notes', 'notes', doorUrl)]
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

  private async hostDoor(path: string, body: unknown, headers: Record<string, string>): Promise<void> {
    const url = new URL(path, MODULE_ORIGIN)
    const response = await HOST_DOOR(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), { url } as never)
    this.said = response ? { status: response.status, text: await response.text() } : { status: 404, text: '' }
  }

  /** `bring` through the module's door: `as` is who calls, and with what pass. */
  async brings(title: string, space: string, as: 'nobody' | 'another module' | 'an unminted pass' | 'Kehikot'): Promise<void> {
    const headers = await this.headers(as)
    const to = { epic: space.toLowerCase(), parts: [], kehikko: KEHIKKO.key }
    await this.hostDoor(BRING_PATH, { project: this.project, session: this.id(title), to, from: null }, headers)
  }

  async finds(as: 'nobody' | 'Kehikot'): Promise<void> {
    const headers = await this.headers(as)
    await this.hostDoor(FIND_PATH, { project: this.project, refs: ['#9'] }, headers)
  }

  filedUnder(title: string): string | null {
    return this.filed(title, existsSync, readPlaces, homeOf)
  }

  // ------------------------------------------------------------------ /kehikot-here

  /** A conversation id nothing has seen: OpenCode does not list it, and no project has its record. */
  stranger(title: string): void {
    this.ids.set(title, this.nextId())
  }



  // ------------------------------------------------------------------ edit guards

  /** A conversation the module started at the space: its token, and the session folder the module writes for it (`sessionKit`). */
  async startedIn(title: string, space: string): Promise<void> {
    super.startedIn(title, space)
    const token = this.keys.get(title)!
    const kit = await sessionKit([], { base: this.dir('config'), fetch: nothingThere, timeoutMs: 200, token })
    this.kits.push(kit.dir)
    this.sessionFolders.set(title, kit.dir)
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
    this.removeFolders()
  }
}
