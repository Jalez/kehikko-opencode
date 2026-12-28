import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'

import { answer } from '../doors.ts'
import { Runs, headless, type ActivityRow } from '../live.ts'
import { MANIFEST } from '../manifest.ts'
// @ts-expect-error -- OpenCode loads the plugin as plain JavaScript.
import { KehikotPlugin } from '../plugin/opencode/kehikot.js'
import { PROGRAM } from '../program.ts'
import { flushRecord } from '../record.ts'
import type { OpenCodeWorld } from './world.ts'

/*
 * The real plugin, given the bus events OpenCode 1.19.5 publishes (their shape is from its source, `session/retry.ts`:
 * no account here has met a limit), talking to the real door of the real `Runs`.
 */
const HELD = Symbol.for('kehikot.opencode.runs')
const MINUTE = 60_000

/** The module's runs, which its door asks for, and their restart. */
function module(w: OpenCodeWorld) {
  let passed = 0
  const make = () => new Runs({
    program: { ...PROGRAM, active: async () => ({ known: true, active: [] }) },
    spawn: () => ({ pid: 0, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
    now: () => Date.now() + passed, port: () => 9, doors: async () => [], place: async () => null,
    screen: headless, every: null, watchEvery: null, meterEvery: null,
  })
  const held = globalThis as { [HELD]?: Runs }
  const had = held[HELD]
  const one = {
    runs: make(),
    async restart() {
      flushRecord()
      one.runs.endAll()
      one.runs = held[HELD] = make()
      one.runs.know(w.project)
      await one.runs.recovered(w.project)
      await one.runs.readCutOffs(w.project, true)
    },
    pass(minutes: number) {
      passed += minutes * MINUTE
    },
  }
  held[HELD] = one.runs
  w.after(() => {
    one.runs.endAll()
    if (had) held[HELD] = had
    else delete held[HELD]
  })
  return one
}

/** A new conversation in a space, at its first prompt, with its plugin. */
async function start(w: OpenCodeWorld, runs: Runs, epic: string) {
  const viewer = { output() {}, say() {}, close() {} }
  const live = await runs.open({ what: 'session', projectPath: w.project, place: { epic, parts: [], kehikko: { key: 'k1a2b3c4' } }, session: null, cols: 80, rows: 24 }, viewer)
  if ('code' in live) throw new Error(live.why)
  /* Nobody has it on screen, so what it waits for is an Inbox line. */
  runs.look(live, viewer, false)
  const session = w.conversation(epic)
  const env = { KEHIKOT_TELL_PORT: '9', KEHIKOT_TELL_SECRET: live.secret!, KEHIKOT_TELL_SESSION: live.id }
  const plugin = await KehikotPlugin({}, { env, kit: w.project, fetch: async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url)
    const said = await answer('POST', pathname, searchParams, null, new Headers(init.headers).get('x-module-ticket'))
    return new Response(null, { status: said?.status ?? 404 })
  } })
  await plugin['chat.message']({ sessionID: session }, { message: { id: 'm' }, parts: [{ type: 'text', text: 'Hello' }] })
  return {
    session,
    event: (type: string, properties: object) => plugin.event({ event: { type, properties } }),
    /* A new conversation is recorded a moment after its first prompt: a limit can come before that. */
    recorded: () => runs.settle(live),
  }
}

async function limits(w: OpenCodeWorld) {
  const project = w.project
  const app = module(w)
  const auth = await start(w, app.runs, 'auth')
  const docs = await start(w, app.runs, 'docs')
  let begun = [auth, docs]
  const recorded = async () => {
    for (const one of begun) await one.recorded()
  }
  const retry = (sessionID: string, wait: number, reason?: string, message = 'retrying') =>
    auth.event('session.status', { sessionID, status: { type: 'retry', attempt: 1, message, next: Date.now() + wait, ...(reason ? { action: { reason, provider: 'opencode' } } : {}) } })
  const answered = (more: object) =>
    auth.event('message.updated', { info: { id: `msg-${Math.random()}`, sessionID: auth.session, role: 'assistant', time: { created: Date.now(), completed: Date.now() }, providerID: 'opencode', modelID: 'm', cost: 0, ...more } })
  const out = (rows: ActivityRow[]) => rows.filter((row) => row.event === 'out-of-usage')
  const list = async () => {
    await recorded()
    return out(await app.runs.inboxOf(project))
  }
  return {
    account: (hours: number) => retry(auth.session, hours * 60 * MINUTE, 'account_rate_limit'),
    free: () => retry(auth.session, 2000, 'free_tier_limit'),
    async subagent(hours: number) {
      const child = `${auth.session}child`
      await auth.event('session.created', { info: { id: child, parentID: auth.session, title: 'Look (@explore subagent)' } })
      await retry(child, hours * 60 * MINUTE, 'account_rate_limit')
    },
    async stops() {
      await answered({ tokens: { input: 900, output: 0 } })
      await answered({ tokens: { input: 900, output: 40 }, error: { name: 'APIError' } })
      await auth.event('session.idle', { sessionID: auth.session })
    },
    answers: () => answered({ tokens: { input: 900, output: 40 } }),
    async ordinary() {
      await retry(auth.session, 2000, undefined, 'Provider is overloaded')
      await retry(auth.session, 5 * MINUTE, undefined, 'Rate limit exceeded: 429')
    },
    async only() {
      const rows = await list()
      expect(rows.map((row) => [row.session, row.state, row.place?.epic])).toEqual([[auth.session, 'attention', 'auth']])
      expect(MANIFEST.events?.some((one) => one.id === 'out-of-usage')).toBe(true)
      expect(out(app.runs.activity(`${project}-other`))).toEqual([])
    },
    async none() {
      expect(await list()).toEqual([])
    },
    async full() {
      const more: Awaited<ReturnType<typeof start>>[] = []
      for (let i = 0; i < 65; i += 1) more.push(await start(w, app.runs, `space-${i}`))
      for (const one of [docs, ...more]) await one.event('permission.asked', { sessionID: one.session, permission: 'bash', patterns: ['ls'] })
      const rows = app.runs.activity(project)
      expect(rows).toHaveLength(64)
      expect(rows[0]?.session).toBe(auth.session)
      expect(out(rows)).toHaveLength(1)
    },
    async restarts() {
      await recorded()
      begun = []
      await app.restart()
    },
    pass: app.pass,
  }
}

export const usageSteps = defineSteps<OpenCodeWorld>((step) => {
  const cases = new WeakMap<OpenCodeWorld, Awaited<ReturnType<typeof limits>>>()
  const at = (w: OpenCodeWorld) => cases.get(w)!
  step('a new conversation works beside another one', async (w) => { cases.set(w, await limits(w)) })
  step('OpenCode reports an account limit that resets in {int} hours', (w, hours) => at(w).account(Number(hours)))
  step('OpenCode reports a free limit and says only when it retries', (w) => at(w).free())
  step('a subagent of it reports an account limit that resets in {int} hours', (w, hours) => at(w).subagent(Number(hours)))
  step('OpenCode retries because the provider is overloaded or its rate limit is short', (w) => at(w).ordinary())
  step('the turn stops with no answer', (w) => at(w).stops())
  step('OpenCode answers', (w) => at(w).answers())
  step('only that conversation is out of usage, in its own space', (w) => at(w).only())
  step('it is still said when the Inbox list is full', (w) => at(w).full())
  step('no conversation is out of usage', (w) => at(w).none())
  step('the module restarts', (w) => at(w).restarts())
  step('{int} hours pass', (w, hours) => at(w).pass(Number(hours) * 60))
  step('{int} minutes pass', (w, minutes) => at(w).pass(Number(minutes)))
})
