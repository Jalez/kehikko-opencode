import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { listing, ordered } from '../doors.ts'
import { Runs, headless, placeEntryFor } from '../live.ts'
import { placeKey } from '../place.ts'
import { attach, flushRecord, homeOf, readPlaces, recordParses, type Places } from '../record.ts'

/*
 * A project with hundreds of spaces holds hundreds of conversations, and a listing asks the record about each of
 * them (the folder each ran in, through the agent kit's `inFolders`), orders them by the places that list them
 * (`ordered`), and a delivery look finds each one's place (`placeEntryFor`). Reading and parsing the whole file for
 * every one of those, and scanning every place for every conversation, held this process's one thread for most of a
 * second per listing. The record is read once per event, parsed once per version, and its places indexed once per
 * version (the agent kit's `record/reads`).
 */
const project = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-record-reads-')))
afterAll(() => rmSync(project, { recursive: true, force: true }))

const N = 120
const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const placeOf = (n: number) => ({ epic: 'big', parts: [`c${n}`], kehikko: { key: 'main' }, kehikkoName: 'Main', space: [{ id: 'big', name: 'Big' }, { id: `c${n}`, name: `Child ${n}` }] })
for (let n = 1; n <= N; n++) attach(project, placeOf(n), id(n), { label: `work ${n}` })
/* One conversation listed in two places of the same space: it is "near" the place it is not shown at. */
attach(project, placeOf(2), id(1))
flushRecord()

/** The record as read, with every enumeration of its places counted. */
function counted(): { places: Places; enumerations: () => number } {
  const read = readPlaces(project)
  if (!read.ok) throw new Error(read.error)
  let n = 0
  const places = new Proxy(read.value.places, {
    ownKeys(target) {
      n += 1
      return Reflect.ownKeys(target)
    },
  })
  return { places: Object.freeze({ ...read.value, places }), enumerations: () => n }
}

describe('the record, in a project with many spaces', () => {
  test('is the same value for every read of one event, and nothing may change it', () => {
    const one = readPlaces(project)
    const two = readPlaces(project)
    if (!one.ok || !two.ok) throw new Error('unread')
    expect(two.value).toBe(one.value)
    expect(Object.isFrozen(one.value.sessions)).toBe(true)
    expect(Object.keys(one.value.sessions)).toHaveLength(N)
  })

  test('a listing parses it at most once, whatever the number of conversations, and an unchanged file not again', async () => {
    const runs = new Runs({ spawn: () => { throw new Error('nothing is started by reading') }, screen: headless })
    await listing(project, placeKey(placeOf(1)), runs)
    const before = recordParses.count
    await listing(project, placeKey(placeOf(1)), runs)
    await listing(project, placeKey(placeOf(N)), runs)
    expect(recordParses.count - before).toBe(0)
  })

  test('its places are enumerated once per version, not once per conversation, and say what they said', () => {
    const { places, enumerations } = counted()
    const held = Array.from({ length: N }, (_, n) => ({ id: id(n + 1) }) as Parameters<typeof ordered>[0][number])
    const near = ordered(held, [id(3)], placeKey(placeOf(3)), places)
    for (let n = 1; n <= N; n++) placeEntryFor(places, id(n))
    for (let n = 1; n <= N; n++) homeOf(places, id(n))
    expect(enumerations()).toBeLessThanOrEqual(1)
    expect(near[0]!.one.id).toBe(id(1))
    expect(near[0]!.near).toHaveLength(2)
    expect(placeEntryFor(places, id(5))).toBe(places.places[placeKey(placeOf(5))]!)
  })

  test('a change is read back at once, in the same event', () => {
    const extra = id(N + 1)
    const before = readPlaces(project)
    attach(project, placeOf(1), extra)
    const after = readPlaces(project)
    if (!before.ok || !after.ok) throw new Error('unread')
    expect(Object.hasOwn(before.value.sessions, extra)).toBe(false)
    expect(Object.hasOwn(after.value.sessions, extra)).toBe(true)
  })
})
