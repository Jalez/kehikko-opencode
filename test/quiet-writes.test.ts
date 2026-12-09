import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { moduleFile } from 'kehikot-module-protocol'

import { ID } from '../manifest.ts'
import { attach, markSession, readPlaces, readSettings, writeSettings } from '../record.ts'

/*
 * No change, no write; one write per change. A work machine's antivirus scans every file that changes,
 * and the record was written twice per turn (its working mark, then since when) and again with what it
 * already held.
 */

const made: string[] = []
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'kehikot-quiet-writes-'))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const METHODS = { epic: 'thesis', parts: ['methods'], kehikko: { id: 3 }, kehikkoName: 'writing' }
const A = '11111111-1111-4111-8111-111111111111'

/** The event being handled is over: what was held is written. */
const over = () => new Promise<void>((done) => setTimeout(done, 0))
/** Which file is on disk, and since when: a write (a temporary file renamed over it) changes both. */
const onDisk = (file: string) => {
  const { ino, mtimeMs } = statSync(file)
  return { ino, mtimeMs, text: readFileSync(file, 'utf8') }
}

describe('the place record is written only when it changes, once per event', () => {
  test('a turn’s working mark and its state are one write, at the end of the event', async () => {
    const dir = project()
    attach(dir, METHODS, A)
    await over()
    const file = moduleFile(dir, ID, 'places')!
    const before = onDisk(file)
    markSession(dir, A, (entry) => ((entry.working = new Date(5_000).toISOString()), true))
    markSession(dir, A, (entry) => ((entry.stated = { state: 'working', since: 5_000 }), true))
    /* Read back at once, from what is held; the file is not touched while the event runs. */
    const read = readPlaces(dir)
    expect(read.ok && read.value.sessions[A]?.working).toBe(new Date(5_000).toISOString())
    expect(read.ok && read.value.sessions[A]?.stated).toEqual({ state: 'working', since: 5_000 })
    expect(onDisk(file)).toEqual(before)
    await over()
    const after = JSON.parse(readFileSync(file, 'utf8'))
    expect(after.sessions[A].working).toBe(new Date(5_000).toISOString())
    expect(after.sessions[A].stated).toEqual({ state: 'working', since: 5_000 })
  })

  test('the same again, however often, writes nothing', async () => {
    const dir = project()
    attach(dir, METHODS, A)
    markSession(dir, A, (entry) => ((entry.stated = { state: 'finished', since: 7_000 }), true))
    await over()
    const file = moduleFile(dir, ID, 'places')!
    const before = onDisk(file)
    for (let i = 0; i < 5; i += 1) {
      /* An edit that says it changed something, and changed nothing. */
      markSession(dir, A, (entry) => ((entry.stated = { state: 'finished', since: 7_000 }), true))
      attach(dir, METHODS, A)
      await over()
    }
    expect(onDisk(file)).toEqual(before)
  })

  test('a change undone in the same event writes nothing', async () => {
    const dir = project()
    attach(dir, METHODS, A)
    await over()
    const file = moduleFile(dir, ID, 'places')!
    const before = onDisk(file)
    markSession(dir, A, (entry) => ((entry.working = new Date(9_000).toISOString()), true))
    markSession(dir, A, (entry) => (delete entry.working, true))
    await over()
    expect(onDisk(file)).toEqual(before)
  })

  test('what is held is written when the process exits before the event is over', () => {
    const dir = project()
    const file = moduleFile(dir, ID, 'places')!
    /* A process that changes the record and exits at once, in the same event. */
    const code = `import { attach } from './record.ts'; attach(${JSON.stringify(dir)}, ${JSON.stringify(METHODS)}, ${JSON.stringify(A)}); process.exit(0)`
    const ran = Bun.spawnSync([process.execPath, '-e', code], { cwd: join(import.meta.dir, '..'), env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: dir } })
    expect(ran.exitCode).toBe(0)
    expect(JSON.parse(readFileSync(file, 'utf8')).sessions[A]).toBeDefined()
  })
})

describe('settings', () => {
  test('saved as they are, they are not written again', () => {
    const dir = project()
    writeSettings(dir, readSettings(dir))
    const file = moduleFile(dir, ID, 'settings')!
    const before = onDisk(file)
    for (let i = 0; i < 3; i += 1) writeSettings(dir, readSettings(dir))
    expect(onDisk(file)).toEqual(before)
  })
})
