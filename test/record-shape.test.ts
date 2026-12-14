import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { moduleFile } from 'kehikot-module-protocol'

import { ID } from '../manifest.ts'
import { attach, flushRecord, readSettings, writeSettings } from '../record.ts'

/*
 * What the agent modules' records must agree on before their shared part moves to the agent kit: the
 * settings a press writes and the order a conversation's entry is written in. The same file in every
 * agent module.
 */

const made: string[] = []
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'kehikko-record-shape-'))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const METHODS = { epic: 'thesis', parts: ['methods'], kehikko: { id: 3 }, kehikkoName: 'writing' }
const A = 'ses_11111111111141118111111111111111'
const B = 'ses_22222222222242228222222222222222'

describe('settings', () => {
  test('a press that names one setting keeps every other as the file says it', () => {
    const dir = project()
    expect(writeSettings(dir, { remindTurnEnd: false }).ok).toBe(true)
    const written = writeSettings(dir, { wakeOnMessages: false })
    expect(written.ok && written.value.remindTurnEnd).toBe(false)
    expect(readSettings(dir)).toMatchObject({ remindTurnEnd: false, wakeOnMessages: false })
  })

  test('the defaults are handed out as a copy: changing the folders of one read changes no other', () => {
    const dir = project()
    const first = readSettings(dir)
    first.folders.push('/somewhere')
    expect(readSettings(dir).folders).toEqual([])
  })
})

describe('a conversation’s entry', () => {
  test('keeps its restart state right after `looked`, so every agent module writes the same bytes', () => {
    const dir = project()
    const file = moduleFile(dir, ID, 'places')!
    mkdirSync(dirname(file), { recursive: true })
    const entry = { added: '2026-12-01T00:00:00.000Z', label: 'x', lastActive: null, looked: '2026-12-01T00:00:00.000Z', stated: { state: 'finished', since: 1 }, resumeLine: true, turned: true }
    writeFileSync(file, `${JSON.stringify({ version: 1, places: {}, sessions: { [A]: entry } })}\n`)
    expect(attach(dir, METHODS, B).ok).toBe(true)
    flushRecord()
    const written = JSON.parse(readFileSync(file, 'utf8')) as { sessions: Record<string, object> }
    expect(Object.keys(written.sessions[A]!)).toEqual(['added', 'label', 'lastActive', 'looked', 'turned', 'resumeLine', 'stated'])
  })
})
