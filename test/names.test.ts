import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activityItemsSchema } from 'kehikot-module-protocol'

import { activityRows, recordRows, type Run, type Unviewed } from '../live.ts'
import { branchAt, saidName } from '../names.ts'
import type { Places } from '../record.ts'

/** An Inbox line says which conversation it is about: never only what kind of thing it is. */

let root = ''
let portal = ''
/* Two ids made in the same minute: the same head. */
const A = '019a5f3c-0000-7000-8000-00000000aaaa'
const B = '019a5f3c-0000-7000-8000-00000000bbbb'

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'kehikko-names-'))
  portal = join(root, 'portal')
  mkdirSync(join(portal, '.git'), { recursive: true })
  writeFileSync(join(portal, '.git', 'HEAD'), 'ref: refs/heads/fix/login\n')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const run = (over: Record<string, unknown>): Run =>
  ({ what: 'session', ended: false, state: 'needs-you', id: A, settled: A, label: '', projectPath: portal, startedAt: 1_700_000_000_000, at: null, stateSince: 1000, background: 0, turned: true, seen: false, looking: new Set(), ...over }) as unknown as Run

describe('the branch a folder is on', () => {
  test('a checkout’s, a worktree’s, and none where it is detached or no checkout', () => {
    expect(branchAt(portal)).toBe('fix/login')
    const tree = join(root, 'tree')
    const git = join(portal, '.git', 'worktrees', 'tree')
    mkdirSync(git, { recursive: true })
    mkdirSync(tree)
    writeFileSync(join(git, 'HEAD'), 'ref: refs/heads/spare\n')
    writeFileSync(join(tree, '.git'), `gitdir: ${git}\n`)
    expect(branchAt(tree)).toBe('spare')
    writeFileSync(join(git, 'HEAD'), '0123456789abcdef\n')
    expect(branchAt(tree)).toBe('')
    expect(branchAt(root)).toBe('')
  })
})

describe('what a conversation is called', () => {
  test('its own name, on one line', () => {
    expect(saidName({ label: '  fix\n the  login ', projectPath: portal, id: A, started: 1 })).toBe('fix the login')
  })

  test('else its folder, branch, the end of its id, and when it started', () => {
    expect(saidName({ label: ' ', projectPath: portal, id: A, started: 1_700_000_000_000 })).toMatch(/^portal \(fix\/login\) · 0000aaaa · started \d+ Nov \d\d:\d\d$/)
    expect(saidName({ label: '', projectPath: root, id: A, started: Number.NaN })).toBe(`${root.split('/').at(-1)} · 0000aaaa`)
  })
})

describe('the rows', () => {
  test('two untitled conversations that wait are told apart, and are one group', () => {
    const rows = activityRows([run({}), run({ id: B, settled: B })])
    expect(rows.map((row) => row.label).sort()).toEqual([
      expect.stringMatching(/^portal \(fix\/login\) · 0000aaaa · started /),
      expect.stringMatching(/^portal \(fix\/login\) · 0000bbbb · started /),
    ])
    expect(rows.map((row) => row.group)).toEqual(['waiting', 'waiting'])
    expect(activityItemsSchema.safeParse(rows).success).toBe(true)
  })

  test('one that works, or ended its turn, is in no group', () => {
    for (const state of ['working', 'finished']) expect(activityRows([run({ state })])[0]).not.toHaveProperty('group')
  })

  test('it ends when the session does, or answers', () => {
    expect(activityRows([run({})])).toHaveLength(1)
    expect(activityRows([run({ ended: true })])).toEqual([])
    expect(activityRows([run({ state: 'working' })])[0]).toMatchObject({ state: 'working' })
    expect(activityRows([run({ state: null })])).toEqual([])
  })

  test('one listed with no view of it, and one the record alone tells of, are named too', () => {
    const listed: Unviewed = { session: B, projectPath: portal, at: { epic: null, parts: [], kehikko: null }, label: '', state: 'needs-you', since: 5, turned: true }
    expect(activityRows([], null, [listed])[0]!.label).toBe('portal (fix/login) · 0000bbbb')
    const key = 'epic=-;parts=-;kehikko=-'
    const places = {
      places: { [key]: { epic: null, parts: [], kehikko: null, sessions: [A], current: A } },
      sessions: { [A]: { label: '', added: '2023-11-14T22:13:20.000Z', cutOff: { through: 1, open: [{ at: 1, kind: 'ended', summary: 'x', tasks: 1 }] } } },
    } as unknown as Places
    expect(recordRows(places, portal, 2)[0]!.label).toMatch(/^portal \(fix\/login\) · 0000aaaa · started \d+ Nov \d\d:\d\d: /)
  })
})
