import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { instanceKey, moduleFile } from 'kehikot-module-protocol'

import { ID } from '../ids.ts'
import { placeKey } from '../place.ts'
import { PROGRAM } from '../program.ts'
import { attach, born, readPlaces, sessionsAt } from '../record.ts'
import { DEFAULTS, SETTINGS } from '../settings.ts'
import { MANIFEST } from '../manifest.ts'

/*
 * The agent kit's rules, as this module holds them: the same tests in every agent module.
 */

const made: string[] = []
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'kehikko-opencode-space-'))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const read = (dir: string) => {
  const one = readPlaces(dir)
  if (!one.ok) throw new Error(one.error)
  return one.value
}
const at = (space: string[], kehikko: { key: string } | null = null) => ({ epic: space[0] ?? null, parts: space[1] ? [space[1]] : [], kehikko, space: space.map((id) => ({ id })) })

describe('a conversation is its space’s, at any depth', () => {
  test('a depth-3 space gets its own conversation, apart from its parent and siblings', () => {
    const dir = project()
    born(dir, at(['a', 'b', 'c']), A, null)
    born(dir, at(['a', 'b', 'd']), B, null)
    born(dir, at(['a', 'b']), C, null)
    const places = read(dir)
    expect(sessionsAt(places, instanceKey(['a', 'b', 'c'], ID))).toEqual([A])
    expect(sessionsAt(places, instanceKey(['a', 'b', 'd'], ID))).toEqual([B])
    expect(sessionsAt(places, instanceKey(['a', 'b'], ID))).toEqual([C])
    expect(places.sessions[A]!.home).toBe('a/b/c:kehikot.opencode')
  })

  test('a kehikko swap keeps it: the same space on another kehikko is the same place', () => {
    const dir = project()
    attach(dir, at(['a', 'b', 'c'], { key: 'first' }), A)
    expect(placeKey(at(['a', 'b', 'c'], { key: 'second' }))).toBe(placeKey(at(['a', 'b', 'c'], { key: 'first' })))
    expect(sessionsAt(read(dir), placeKey(at(['a', 'b', 'c'], { key: 'second' })))).toEqual([A])
  })

  test('the root space is a space like any other', () => {
    const dir = project()
    born(dir, at([]), A, null)
    expect(sessionsAt(read(dir), ':kehikot.opencode')).toEqual([A])
  })

  test('older records are found under their space, the most recent first, and left in the file', () => {
    const dir = project()
    const file = moduleFile(dir, ID, 'places')!
    mkdirSync(dirname(file), { recursive: true })
    const older = {
      'epic=a;parts=b;kehikko=key:old': { epic: 'a', parts: ['b'], kehikko: { key: 'old', name: 'Old' }, sessions: [A], current: A },
      'epic=a;parts=b;kehikko=-': { epic: 'a', parts: ['b'], kehikko: null, sessions: [B], current: B },
      'epic=a;parts=b+c;kehikko=3': { epic: 'a', parts: ['b', 'c'], kehikko: { id: 3, name: 'Wide' }, sessions: [C] },
    }
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        places: older,
        sessions: { [A]: { added: '2026-01-01T00:00:00.000Z', label: 'a', lastActive: '2026-01-02T00:00:00.000Z' }, [B]: { added: '2026-03-01T00:00:00.000Z', label: 'b', lastActive: '2026-03-02T00:00:00.000Z' }, [C]: { added: '2026-02-01T00:00:00.000Z', label: 'c', lastActive: null } },
      }),
    )
    const places = read(dir)
    expect(sessionsAt(places, 'a/b:kehikot.opencode')).toEqual([B, A])
    expect(places.places['a/b:kehikot.opencode']!.current).toBe(B)
    expect(sessionsAt(places, 'a:kehikot.opencode')).toEqual([C])
    /* Reading wrote nothing; a write keeps every older entry as it was. */
    attach(dir, at(['a', 'b']), A)
    const written = JSON.parse(readFileSync(file, 'utf8'))
    for (const [key, entry] of Object.entries(older)) expect(written.places[key]).toEqual(entry)
  })
})

describe('the rest of the kit’s rules, here', () => {
  test('a sub-agent resolves to its parent through the kit’s seam; none is nothing', async () => {
    /* An id no other test has used: the program keeps what it learned of an id between tests. */
    expect(await PROGRAM.topOf(project(), randomUUID())).toBeNull()
  })

  test('the settings are declared in the kit’s order: resume and the model first, the folders after the module’s own', () => {
    const keys = SETTINGS.map((one) => one.key)
    expect(keys.slice(0, 2)).toEqual(['resumeCutOff', 'model'])
    expect(keys.slice(-4)).toEqual(['folders', 'remindTurnEnd', 'wakeOnMessages', 'actOnMessages'])
    expect(DEFAULTS.folders).toEqual([])
  })

  test('the manifest keeps nothing per kehikko', () => {
    expect(MANIFEST.modes?.map((one) => one.scope)).toEqual(['epic', 'project'])
    expect(MANIFEST.reacts).not.toContain('parts')
    expect(MANIFEST.partless).toBeTruthy()
  })
})

