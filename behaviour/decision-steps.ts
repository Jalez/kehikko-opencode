import { submission } from 'kehikot-agent-kit/serve/delivery'
// @ts-expect-error -- OpenCode loads the plugin as plain JavaScript.
import { KehikotPlugin } from '../plugin/opencode/kehikot.js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { answer } from '../doors.ts'
import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'
import { agentMessageSchema, typedMessages } from 'kehikot-module-protocol'
import { Runs, headless, rememberPlaced } from '../live.ts'
import { ID } from '../manifest.ts'
import { PROGRAM } from '../program.ts'
import { born, flushRecord, markSession, readPlaces } from '../record.ts'
import type { OpenCodeWorld } from './world.ts'

async function questions(w: OpenCodeWorld, legacy = false) {
  const session = w.conversation('Decision')
  const place = { epic: 'auth', parts: [], kehikko: { key: 'k1a2b3c4' } }
  const project = w.project
  expect(born(project, place, session, null).ok).toBe(true)
  let time = Date.now()
  const make = () => new Runs({
    program: { ...PROGRAM, active: async () => ({ known: true, active: [] }) },
    spawn: () => ({ pid: 0, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
    now: () => time, port: () => 9, doors: async () => [], place: async () => null,
    screen: headless, every: null, watchEvery: null, meterEvery: null,
  })
  let runs = make()
  const live = await runs.open({ what: 'session', projectPath: project, place, session, cols: 80, rows: 24 }, { output() {}, say() {}, close() {} })
  if ('code' in live) throw new Error(live.why)
  const token = live.token!
  const signal = (event: string) => expect(runs.heard(live.id, live.secret, event, session)).toBe(true)
  const ask = () => {
    signal('UserPromptSubmit')
    expect(runs.tellFinished(token, 'needs-decision', 'Proceed?', ['Yes', 'No'])).toBeTruthy()
    signal('Stop')
    return live.decision!.id
  }
  if (legacy) {
    expect(markSession(project, session, entry => {
      entry.decision = { at: time, text: 'Proceed?', choices: ['Yes', 'No'] }
      return true
    }).ok).toBe(true)
    flushRecord()
  }
  const first = legacy ? `legacy-${time}` : ask()
  const second = ask()
  const pending = async () => (await runs.inboxOf(project)).filter(row => row.event === 'needs-decision')
  const item = (id: string) => `${session}:decision:${id}`
  const code = async (id: string) => (await pending()).find(row => row.id === item(id))!.detail.split(' ')[4]!
  const chat = (text: string) => runs.context('UserPromptSubmit', session, token, text)
  const history = () => {
    const read = readPlaces(project)
    if (!read.ok) throw new Error(read.error)
    return read.value.sessions[session]!.decisions!
  }
  const message = agentMessageSchema.parse({
    id: 1, at: new Date().toISOString(), from: { module: 'kehikot.inbox', name: 'Inbox', person: true, session: null, place: { epic: null, kehikko: null } },
    to: { session: { module: ID, session } }, answers: 'Proceed?', answerItem: { module: ID, id: item(first) }, body: 'Yes',
  })
  return {
    async adopted() {
      rememberPlaced(token, project)
      const said = await answer('POST', '/mcp', new URLSearchParams({ 'kehikot-place': token }), {
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'tell_finished', arguments: { event: 'needs-decision', label: 'Which branch?', choices: ['Main', 'Release'] } },
      }, null)
      expect(said?.status).toBe(200)
      flushRecord()
      runs = make()
      runs.know(project)
      const question = (await pending()).find(row => row.question?.text === 'Which branch?')!
      expect(question.question?.choices).toEqual(['Main', 'Release'])
      const choice = question.question!.choices![1]!
      runs.received(token, [{ ...message, answers: question.question!.text, answerItem: { module: ID, id: question.id }, body: choice }])
      expect(history().at(-1)?.closed).toEqual({ at: time, kind: 'answered', answer: 'Release' })
    },
    async unrelated() {
      runs.type(live, 'New task\r')
      signal('UserPromptSubmit')
      runs.tellFinished(token, 'done', '')
      signal('Stop')
      time += 60_000
      runs.heardPrompt(session, time)
      await runs.readCutOffs(project, true)
      const report = { ...message, from: { ...message.from, person: false }, body: `reply ${await code(first)} Yes` }
      const framed = typedMessages([report])
      expect(await submission(done => runs.deliver(session, framed, [report], done))).toBe('submitted')
      await Bun.sleep(125) // release the prompt before the next simulated turn
      await chat(framed)
      runs.received(token, [{ ...message, answerItem: undefined }, { ...message, to: { project: true } }])
    },
    async both() {
      expect(first).not.toBe(second)
      for (const row of await pending()) expect(row.question?.choices).toEqual(['Yes', 'No'])
      expect((await pending()).map(row => row.id).sort()).toEqual([item(first), item(second)].sort())
    },
    async inbox() {
      time += 60_000
      expect(await submission(done => runs.deliver(session, typedMessages([message]), [message], done))).toBe('submitted')
      flushRecord()
      runs = make()
      runs.know(project)
    },
    async restored() {
      runs.received(token, [{ ...message, body: 'Stale' }])
      await chat(`reply ${first.startsWith('legacy-') ? first : first.slice(0, 8)} Stale`)
      expect(history()[0]?.closed?.kind).toBe('answered')
      expect(history()[0]?.closed).toMatchObject({ answer: 'Yes' })
      expect((await pending()).map(row => row.id)).toEqual([item(second)])
      expect((await pending())[0]?.question?.choices).toEqual(['Yes', 'No'])
    },
    async reply() {
      rememberPlaced(token, project)
      const kit = join(project, 'kehikot')
      mkdirSync(kit)
      writeFileSync(join(kit, 'token'), token)
      writeFileSync(join(kit, 'origin'), 'http://127.0.0.1:9')
      const bodies: string[] = []
      const plugin = await KehikotPlugin({}, { env: {}, kit, fetch: async (url: string, init: RequestInit) => {
        const { pathname, searchParams } = new URL(url)
        const body = typeof init.body === 'string' ? init.body : ''
        if (body) bodies.push(body)
        if (searchParams.get('event') !== 'UserPromptSubmit') return new Response(null, { status: 204 })
        const result = await answer('POST', pathname, searchParams, body ? JSON.parse(body) : null, new Headers(init.headers).get('x-module-ticket'))
        return new Response(result?.raw ? String(result.raw.bytes) : null, { status: result?.status ?? 404 })
      } })
      const command = `reply ${await code(second)} No`
      for (const text of ['Other work', 'reply tomorrow please', command]) {
        const output = { message: { id: 'm' }, parts: [{ type: 'text', text }] }
        await plugin['chat.message']({ sessionID: session }, output)
        if (text === command) expect(output.parts.at(-1)?.text).toContain('Proceed?')
      }
      expect(bodies).toEqual([JSON.stringify({ prompt: command })])
    },
    async answered() {
      expect(await pending()).toHaveLength(0)
      const closed = (await runs.inboxOf(project)).filter(row => row.id.includes(':decision:'))
      expect(closed.map(row => row.id).sort()).toEqual([item(first), item(second)].sort())
      for (const row of closed) {
        expect(row.state).toBe('done')
        expect(row.session).toBe(session)
        expect(row.question).toBeUndefined()
        expect(row.detail).toBe('answered')
      }
      expect(history().map(one => one.closed)).toEqual([{ kind: 'answered', at: time, answer: 'Yes' }, { kind: 'answered', at: expect.any(Number), answer: 'No' }])
    },
    async expire() {
      time += 25 * 60 * 60 * 1000
      flushRecord()
      runs = make()
      const rows = await runs.inboxOf(project)
      expect(rows.filter(row => row.id.includes(':decision:'))).toHaveLength(0)
      expect(history().map(one => one.closed?.kind)).toEqual(['answered', 'answered'])
    },
    async retire() {
      await chat(`supersede ${await code(second)} ${await code(first)}`)
      await chat(`reply ${await code(first)}`)
      expect(await pending()).toHaveLength(2)
      await chat(`supersede ${await code(first)} ${await code(second)}`)
      await chat(`cancel ${await code(second)}`)
    },
    retired() {
      expect(history().map(one => one.closed)).toEqual([{ kind: 'superseded', at: time, by: second, confirmed: true }, { kind: 'cancelled', at: time }])
    },
  }
}

export const decisionSteps = defineSteps<OpenCodeWorld>(step => {
  const cases = new WeakMap<OpenCodeWorld, Awaited<ReturnType<typeof questions>>>()
  step('a legacy question with choices is followed by an identical question', async w => { cases.set(w, await questions(w, true)) })
  step('OpenCode has asked the same question twice', async w => { cases.set(w, await questions(w)) })
  step('I answer a third question by choosing a saved Inbox option after restart', w => cases.get(w)!.adopted())
  step('I start another task and a report wakes the session', w => cases.get(w)!.unrelated())
  step('both questions still need me', w => cases.get(w)!.both())
  step('I answer the first question from the Inbox', w => cases.get(w)!.inbox())
  step('only the second question needs me after restart', w => cases.get(w)!.restored())
  step('I reply to the second question by code in chat', w => cases.get(w)!.reply())
  step('both answers are recorded against their own questions', w => cases.get(w)!.answered())
  step('neither question reopens when its closure notice expires', w => cases.get(w)!.expire())
  step('I confirm the second question replaces the first and cancel the second', w => cases.get(w)!.retire())
  step('the record shows the replacement and cancellation', w => cases.get(w)!.retired())
})
