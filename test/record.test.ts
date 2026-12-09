import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { moduleFile } from 'kehikot-module-protocol'

import { ID } from '../manifest.ts'
import { placeKey } from '../place.ts'
import { IGNORE, attach, detach, follow, markSession, note, readPlaces, rekey, sessionsAt, flushRecord } from '../record.ts'

const made: string[] = []
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'kehikko-opencode-record-'))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const METHODS = { epic: 'thesis', parts: ['methods'], kehikko: { id: 3 }, kehikkoName: 'writing' }
const BOTH = { epic: 'thesis', parts: ['results', 'methods'], kehikko: { id: 3 }, kehikkoName: 'writing' }
const A = 'ses_11111111111141118111111111111111'
const B = 'ses_22222222222242228222222222222222'

const places = (dir: string) => {
  const read = readPlaces(dir)
  if (!read.ok) throw new Error(read.error)
  return read.value
}

describe('the record of which session belongs where', () => {
  test('is kept inside the project, under this module’s own folder, and nowhere else', () => {
    const dir = project()
    expect(places(dir)).toEqual({ version: 1, places: {}, sessions: {} })
    attach(dir, METHODS, A)
    const file = moduleFile(dir, ID, 'places')!
    expect(file.endsWith('/.kehikot/opencode/places.json')).toBe(true)
    flushRecord()
    expect(existsSync(file)).toBe(true)
  })

  test('a place keeps its sessions in the order they were added, and each place its own', () => {
    const dir = project()
    attach(dir, METHODS, A)
    attach(dir, METHODS, B)
    attach(dir, BOTH, B)
    const read = places(dir)
    expect(sessionsAt(read, placeKey(METHODS))).toEqual([A, B])
    /* Two parts picked are standing in the epic: its space (protocol 2.133.0). */
    expect(sessionsAt(read, placeKey(BOTH))).toEqual([B])
    expect(sessionsAt(read, placeKey({ epic: 'thesis', parts: [], kehikko: { id: 3 } }))).toEqual([B])
  })

  test('the file can be read by a person: the key, and beside it the names', () => {
    const dir = project()
    attach(dir, BOTH, A, { label: 'tighten the methods section', lastActive: Date.parse('2026-10-12T15:40:02.000Z') }, Date.parse('2026-10-12T14:00:00.000Z'))
    flushRecord()
    const written = JSON.parse(readFileSync(moduleFile(dir, ID, 'places')!, 'utf8'))
    expect(written).toEqual({
      version: 1,
      places: {
        'thesis:kehikot.opencode': {
          epic: 'thesis',
          parts: ['methods', 'results'],
          kehikko: { id: 3, name: 'writing' },
          sessions: [A],
          current: A,
        },
      },
      sessions: {
        [A]: { added: '2026-10-12T14:00:00.000Z', label: 'tighten the methods section', lastActive: '2026-10-12T15:40:02.000Z' },
      },
    })
  })

  test('attaching twice lists a session once; a renamed kehikko is the same place under its new name', () => {
    const dir = project()
    attach(dir, METHODS, A)
    attach(dir, { ...METHODS, kehikkoName: 'drafting' }, A)
    const read = places(dir)
    expect(Object.keys(read.places)).toEqual([placeKey(METHODS)])
    expect(read.places[placeKey(METHODS)]?.sessions).toEqual([A])
    expect(read.places[placeKey(METHODS)]?.kehikko).toEqual({ id: 3, name: 'drafting' })
  })

  test('disconnecting a session keeps the session, and takes it off every place, not only the one asked from', () => {
    const dir = project()
    attach(dir, METHODS, A, { label: 'first' })
    attach(dir, BOTH, A)
    detach(dir, placeKey(METHODS), A)
    const read = places(dir)
    expect(sessionsAt(read, placeKey(METHODS))).toEqual([])
    expect(sessionsAt(read, placeKey(BOTH))).toEqual([])
    expect(read.sessions[A]?.detached).toMatch(/^\d{4}-/)
    expect(read.sessions[A]?.label).toBe('first')
    expect(detach(dir, 'not a key', A).ok).toBe(false)
  })

  test('what is known about a session is brought up to date, and an unknown one is not invented', () => {
    const dir = project()
    attach(dir, METHODS, A)
    note(dir, A, { label: 'what it was first asked', lastActive: Date.parse('2026-10-12T16:00:00.000Z') })
    note(dir, B, { label: 'nobody listed this one' })
    const read = places(dir)
    expect(read.sessions[A]?.label).toBe('what it was first asked')
    expect(read.sessions[A]?.lastActive).toBe('2026-10-12T16:00:00.000Z')
    expect(read.sessions[B]).toBeUndefined()
  })

  /*
   * The lost update. Every change is read-modify-write, and the only thing
   * that keeps two of them from interleaving is that nothing is awaited
   * between the read and the write. Forty writers released together, each to
   * its own place and all to one: every one of them must be in the file.
   */
  test('many writes at once lose none of them', async () => {
    const dir = project()
    const ids = Array.from({ length: 40 }, (_, n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`)
    await Promise.all(
      ids.map(async (id, n) => {
        await Promise.resolve()
        attach(dir, { epic: 'thesis', parts: [`part-${n}`], kehikko: { id: 1 } }, id)
        await Promise.resolve()
        attach(dir, METHODS, id)
        note(dir, id, { label: `session ${n}` })
      }),
    )
    const read = places(dir)
    expect(sessionsAt(read, placeKey(METHODS)).sort()).toEqual([...ids].sort())
    expect(Object.keys(read.places).length).toBe(41)
    expect(Object.keys(read.sessions).length).toBe(40)
    expect(read.sessions[ids[7]!]?.label).toBe('session 7')
  })

  test('with no project nothing is read from a guess and nothing is written', () => {
    expect(readPlaces(null).ok).toBe(false)
    expect(attach('', METHODS, A).ok).toBe(false)
    expect(attach('relative/path', METHODS, A).ok).toBe(false)
    expect(attach(join(tmpdir(), 'kehikko-opencode-no-such-folder'), METHODS, A).ok).toBe(false)
  })

  test('a file that is not JSON is refused rather than written over', () => {
    const dir = project()
    attach(dir, METHODS, A)
    const file = moduleFile(dir, ID, 'places')!
    flushRecord()
    writeFileSync(file, '{ not json')
    expect(readPlaces(dir).ok).toBe(false)
    expect(attach(dir, METHODS, B).ok).toBe(false)
    flushRecord()
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
  })

  test('what a hand or another release put in the file is left out rather than trusted', () => {
    const dir = project()
    attach(dir, METHODS, A)
    const file = moduleFile(dir, ID, 'places')!
    flushRecord()
    const written = JSON.parse(readFileSync(file, 'utf8'))
    written.places.constructor = { sessions: ['x'] }
    written.places['epic=thesis;parts=b+a;kehikko=1'] = { sessions: ['x'] }
    written.places[placeKey(METHODS)].sessions.push(7, A)
    writeFileSync(file, JSON.stringify(written))
    const read = places(dir)
    expect(Object.keys(read.places)).toEqual([placeKey(METHODS)])
    expect(read.places[placeKey(METHODS)]?.sessions).toEqual([A])
  })

  test('a .kehikot that is a link out of the project is refused rather than followed', () => {
    const dir = project()
    const elsewhere = project()
    symlinkSync(elsewhere, join(dir, '.kehikot'))
    const written = attach(dir, METHODS, A)
    expect(written.ok).toBe(false)
    flushRecord()
    expect(existsSync(join(elsewhere, 'claude'))).toBe(false)
    mkdirSync(join(elsewhere, 'claude'), { recursive: true })
    expect(readPlaces(dir).ok).toBe(false)
  })
})

/**
 * A kehikko by its key, and the files written before there was one.
 *
 * `rekey` is the one place a NAME is compared, and it writes into people's
 * projects: each rule it follows is pinned here on its own.
 */
describe('a place is its space’s, not its kehikko’s (protocol 2.133.0)', () => {
  const C = '33333333-3333-4333-8333-333333333333'
  const D = '44444444-4444-4444-8444-444444444444'
  const WIDE = { epic: 'thesis', parts: ['methods'], kehikko: { key: 'wide' }, kehikkoName: 'Wide', kehikkoId: 3 }
  const NARROW = { epic: 'thesis', parts: ['methods'], kehikko: { key: 'narrow' }, kehikkoName: 'Narrow', kehikkoId: 4 }
  const SPACE = 'thesis/methods:kehikot.opencode'
  const file = (dir: string) => moduleFile(dir, ID, 'places')!
  const raw = (dir: string) => readFileSync(file(dir), 'utf8')
  /** A file as a release before spaces wrote it: entries under keys with a kehikko in them. */
  const old = (dir: string, entries: Record<string, { sessions: string[]; current?: string; own?: string; name?: string }>, lastActive: Record<string, string> = {}) => {
    mkdirSync(join(dir, '.kehikot', 'opencode'), { recursive: true })
    const written = {
      version: 1,
      places: Object.fromEntries(
        Object.entries(entries).map(([key, { sessions, current, own, name }]) => {
          const found = /^epic=([^;]+);parts=([^;]+);kehikko=(key:)?([^;]+)$/.exec(key)!
          const kehikko = found[3] ? { key: found[4], name: name ?? '' } : { id: Number(found[4]), name: name ?? '' }
          return [key, { epic: found[1], parts: found[2] === '-' ? [] : found[2]!.split('+'), kehikko, sessions, ...(current ? { current } : {}), ...(own ? { own } : {}) }]
        }),
      ),
      sessions: Object.fromEntries([A, B, C, D].map((id) => [id, { added: '2026-10-01T00:00:00.000Z', label: `the session ${id.slice(0, 1)}`, lastActive: lastActive[id] ?? null }])),
    }
    writeFileSync(file(dir), `${JSON.stringify(written, null, 2)}\n`)
  }

  test('a conversation is filed under the space, with the kehikko it was last on beside it for reading', () => {
    const dir = project()
    attach(dir, WIDE, A)
    flushRecord()
    expect(JSON.parse(raw(dir)).places).toEqual({
      [SPACE]: { epic: 'thesis', parts: ['methods'], kehikko: { key: 'wide', id: 3, name: 'Wide' }, sessions: [A], current: A },
    })
  })

  test('a kehikko swap keeps the space’s conversation: the same entry, its own and its last open', () => {
    const dir = project()
    attach(dir, WIDE, A)
    /* The space swapped its kehikko: the place it is asked for is the same place. */
    expect(placeKey(NARROW)).toBe(placeKey(WIDE))
    expect(sessionsAt(places(dir), placeKey(NARROW))).toEqual([A])
    attach(dir, NARROW, B)
    const read = places(dir)
    expect(Object.keys(read.places)).toEqual([SPACE])
    expect(read.places[SPACE]).toMatchObject({ sessions: [A, B], current: B, kehikko: { key: 'narrow', id: 4, name: 'Narrow' } })
  })

  test('an older file is found lazily: the space’s entry is made from its kehikot’s, the most recent first, and nothing is deleted', () => {
    const dir = project()
    old(
      dir,
      {
        'epic=thesis;parts=methods;kehikko=key:wide': { sessions: [A, B], current: B, own: A, name: 'Wide' },
        'epic=thesis;parts=methods;kehikko=key:narrow': { sessions: [C], current: C, own: C, name: 'Narrow' },
        'epic=thesis;parts=-;kehikko=3': { sessions: [D], current: D, name: 'Old' },
      },
      { [A]: '2026-10-02T00:00:00.000Z', [B]: '2026-10-03T00:00:00.000Z', [C]: '2026-11-01T00:00:00.000Z' },
    )
    flushRecord()
    const before = raw(dir)
    const read = places(dir)
    /* Narrow was used last: its conversation is the space's, Wide's are in its list. */
    expect(read.places[SPACE]).toEqual({ epic: 'thesis', parts: ['methods'], kehikko: { key: 'narrow', name: 'Narrow' }, sessions: [C, A, B], current: C, own: C })
    expect(read.places['thesis:kehikot.opencode']).toMatchObject({ sessions: [D], current: D, kehikko: { id: 3, name: 'Old' } })
    expect(Object.keys(read.places).sort()).toEqual([SPACE, 'thesis:kehikot.opencode'])
    /* Reading wrote nothing. */
    flushRecord()
    expect(raw(dir)).toBe(before)
    /* The next write keeps every older entry as it was, beside the space's. */
    attach(dir, NARROW, D)
    flushRecord()
    const written = JSON.parse(raw(dir)).places
    expect(written['epic=thesis;parts=methods;kehikko=key:wide']).toEqual(JSON.parse(before).places['epic=thesis;parts=methods;kehikko=key:wide'])
    expect(written['epic=thesis;parts=methods;kehikko=key:narrow']).toEqual(JSON.parse(before).places['epic=thesis;parts=methods;kehikko=key:narrow'])
    expect(written[SPACE].sessions).toEqual([C, A, B, D])
  })

  test('once the space has its own entry, the older ones are not folded in again: one taken off does not come back', () => {
    const dir = project()
    old(dir, { 'epic=thesis;parts=methods;kehikko=key:wide': { sessions: [A, B], current: B } })
    detach(dir, SPACE, B)
    const read = places(dir)
    expect(sessionsAt(read, SPACE)).toEqual([A])
    expect(Object.keys(read.places)).toEqual([SPACE])
  })

  test('a conversation that belonged to an older key belongs to its space’s', () => {
    const dir = project()
    old(dir, { 'epic=thesis;parts=methods;kehikko=key:wide': { sessions: [A] } })
    flushRecord()
    const written = JSON.parse(raw(dir))
    written.sessions[A].home = 'epic=thesis;parts=methods;kehikko=key:wide'
    writeFileSync(file(dir), JSON.stringify(written))
    expect(places(dir).sessions[A]?.home).toBe(SPACE)
  })

  test('bringing an older file across to a kehikko’s key has nothing left to do', () => {
    const dir = project()
    old(dir, { 'epic=thesis;parts=-;kehikko=3': { sessions: [A], name: 'writing' } })
    flushRecord()
    const before = raw(dir)
    expect(rekey(dir, { key: '4072c9e5', name: 'writing' })).toEqual({ ok: true, value: { moved: 0 } })
    flushRecord()
    expect(raw(dir)).toBe(before)
  })

  test('among other writes at once, none is lost', async () => {
    const dir = project()
    old(dir, { 'epic=thesis;parts=methods;kehikko=key:wide': { sessions: [A] } })
    await Promise.all(Array.from({ length: 20 }, (_, n) => Promise.resolve().then(() => attach(dir, { epic: 'thesis', parts: [`p-${n}`], kehikko: { key: 'narrow' } }, B))))
    const read = places(dir)
    expect(Object.keys(read.places).length).toBe(21)
    expect(read.places[SPACE]?.sessions).toEqual([A])
  })
})

describe('what is shared with the project’s history', () => {
  test('the record is not, by default: the first write puts a .gitignore beside it naming it', () => {
    const dir = project()
    attach(dir, METHODS, A)
    const ignore = join(dir, '.kehikot', 'opencode', '.gitignore')
    flushRecord()
    expect(readFileSync(ignore, 'utf8')).toBe(IGNORE)
    const rules = IGNORE.split('\n').filter((line) => line && !line.startsWith('#'))
    expect(rules).toEqual(['places.json', 'places.json.*.tmp'])
  })

  test('one that is already there is the person’s, and is never written over — emptied, the record is shared', () => {
    const dir = project()
    mkdirSync(join(dir, '.kehikot', 'opencode'), { recursive: true })
    const ignore = join(dir, '.kehikot', 'opencode', '.gitignore')
    writeFileSync(ignore, '# shared on purpose\n')
    attach(dir, METHODS, A)
    attach(dir, METHODS, B)
    flushRecord()
    expect(readFileSync(ignore, 'utf8')).toBe('# shared on purpose\n')
  })

  test('reading writes nothing, and a project with nothing recorded gets nothing', () => {
    const dir = project()
    expect(places(dir).places).toEqual({})
    flushRecord()
    expect(existsSync(join(dir, '.kehikot'))).toBe(false)
  })
})

describe('a conversation carried on under another id', () => {
  const C = 'ses_33333333333343338333333333333333'
  test('the new id takes the old one’s place everywhere, as current where it was', () => {
    const dir = project()
    const ONE = { epic: 'thesis', parts: [], kehikko: { id: 3 }, kehikkoName: 'writing' }
    const TWO = { epic: 'thesis', parts: ['methods'], kehikko: { id: 3 }, kehikkoName: 'writing' }
    attach(dir, ONE, A, { label: 'first' })
    attach(dir, ONE, B)
    attach(dir, ONE, A)
    attach(dir, TWO, A)
    const read = follow(dir, A, C)
    expect(read.ok).toBe(true)
    const after = readPlaces(dir)
    if (!after.ok) throw new Error(after.error)
    expect(after.value.places[placeKey(ONE)]).toMatchObject({ sessions: [C, B], current: C })
    expect(after.value.places[placeKey(TWO)]).toMatchObject({ sessions: [C], current: C })
    expect(after.value.sessions[C]?.label).toBe('first')
  })

  test('taking the current one off a place leaves it with none', () => {
    const dir = project()
    const ONE = { epic: 'thesis', parts: [], kehikko: { id: 3 }, kehikkoName: 'writing' }
    attach(dir, ONE, A)
    detach(dir, placeKey(ONE), A)
    const after = readPlaces(dir)
    expect(after.ok && after.value.places[placeKey(ONE)]?.current).toBeUndefined()
  })
})

describe('a question that is kept', () => {
  const asked = { at: 5, text: 'Merge now?', choices: ['yes', 'no'] }
  const ask = (dir: string) => {
    attach(dir, METHODS, A)
    markSession(dir, A, (entry) => ((entry.decision = asked), true))
  }

  test('stays through what else is learnt of the conversation, and is the conversation’s when it is carried on', () => {
    const dir = project()
    ask(dir)
    note(dir, A, { label: 'what it was first asked' })
    expect(places(dir).sessions[A]!.decision).toEqual(asked)
    follow(dir, A, B)
    expect(places(dir).sessions[B]!.decision).toEqual(asked)
    expect(places(dir).sessions[A]!.decision).toBeUndefined()
  })

  test('what is not one is left out: no question, no time; choices that could not be offered', () => {
    const dir = project()
    const file = moduleFile(dir, ID, 'places')!
    const read = (decision: unknown) => {
      ask(dir)
      flushRecord()
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      raw.sessions[A].decision = decision
      writeFileSync(file, JSON.stringify(raw))
      return places(dir).sessions[A]!.decision
    }
    for (const bad of [null, 'x', {}, { text: 'Merge?' }, { at: -1, text: 'Merge?' }, { at: 1.5, text: 'Merge?' }, { at: 1, text: ' ' }, { at: 1, text: 7 }]) expect([bad, read(bad)]).toEqual([bad, undefined])
    expect(read({ at: 1, text: 'x'.repeat(2000), choices: 'yes' })).toEqual({ at: 1, text: 'x'.repeat(1000), choices: [] })
    expect(read({ at: 1, text: 'Merge?', choices: ['yes'] })).toEqual({ at: 1, text: 'Merge?', choices: ['yes'] })
  })
})
