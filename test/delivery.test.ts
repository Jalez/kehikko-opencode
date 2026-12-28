import { expect, test } from 'bun:test'
import { submission } from 'kehikot-agent-kit/serve/delivery'
import { OpenCodeWorld } from '../behaviour/world.ts'
import { Runs, headless } from '../live.ts'
import { PROGRAM } from '../program.ts'
import { born, disconnect, flushRecord, markSession } from '../record.ts'

async function terminal(w: OpenCodeWorld) {
  const session = w.conversation('Delivery')
  const projectPath = w.project
  const place = { epic: 'auth', parts: [], kehikko: { key: 'k1a2b3c4' } }
  expect(born(projectPath, place, session, null).ok).toBe(true)
  const writes: string[] = []
  let now = Date.now()
  const runs = new Runs({
    program: { ...PROGRAM, active: async () => ({ known: true, active: [] }) },
    spawn: () => ({ pid: 0, write(data) { writes.push(data) }, resize() {}, kill() {}, onData() {}, onExit() {} }),
    now: () => now, port: () => 9, doors: async () => [], place: async () => null,
    screen: headless, every: null, watchEvery: null, meterEvery: null,
  })
  const run = await runs.open({ what: 'session', projectPath, place, session, cols: 80, rows: 24 }, { output() {}, say() {}, close() {} })
  if ('code' in run) throw new Error(run.why)
  const signal = (event: string, id = session) => runs.heard(run.id, run.secret, event, id)
  signal('UserPromptSubmit')
  now += 1
  signal('Stop')
  run.reminder.ended(now, true)
  now += 60_000
  const send = () => submission(done => runs.deliver(session, 'one message', [], done))
  return { run, runs, session, writes, signal, send }
}

for (const event of ['normal', 'switch', 'permission', 'disconnect', 'ended', 'paste error', 'enter error', 'permission after Enter', 'reminder', 'answers only']) {
  test('OpenCode terminal delivery — ' + event, async () => {
    const w = new OpenCodeWorld()
    try {
      const { run, runs, session, writes, signal, send } = await terminal(w)
      if (event === 'answers only') {
        run.ended = true
        runs.know(w.project)
        expect(markSession(w.project, session, entry => {
          entry.lastActive = new Date(1).toISOString()
          entry.decision = { at: 1, text: 'Proceed?', choices: [] }
          return true
        }).ok).toBe(true)
        expect(runs.deliverySessions().some(one => one.key === session)).toBe(true)
        expect(runs.answersOnly.has(run.token!)).toBe(true)
        expect(runs.wakes.mayWakeFor(run.token!)).toBe(true)
        runs.wakes.woke(session)
        expect(runs.wakes.mayWakeFor(run.token!)).toBe(false)
        return
      }
      if (event === 'reminder') {
        expect(runs.remindStalls()).toBe(1)
        signal('PermissionRequest')
        await Bun.sleep(400)
        expect(writes).toHaveLength(1)
        expect(runs.remindStalls()).toBe(0)
        return
      }
      if (event.endsWith('error')) {
        const write = run.pty.write
        run.pty.write = data => {
          write(data)
          if (data === '\r' || event === 'paste error') throw new Error('partial write')
        }
      }
      const result = send()
      expect(writes).toHaveLength(1)
      if (event !== 'paste error') runs.type(run, 'y')
      if (event === 'switch') {
        signal('SessionStart', w.conversation('Other'))
        signal('SessionStart')
      }
      if (event === 'permission') signal('PermissionRequest')
      if (event === 'disconnect') expect(disconnect(w.project, session).ok).toBe(true)
      if (event === 'ended') run.ended = true
      const submitted = event === 'normal' || event === 'permission after Enter'
      expect(await result).toBe(submitted ? 'submitted' : 'unknown')
      if (event === 'permission after Enter') signal('PermissionRequest')
      await Bun.sleep(150)
      expect(await send()).toBe('rejected')
      expect(writes.slice(1)).toEqual(event === 'normal' ? ['\r', 'y'] : submitted || event === 'enter error' ? ['\r'] : [])
      expect(run.holding).toBeNull()
    } finally {
      flushRecord()
      await w.end()
    }
  })
}
