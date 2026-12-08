import { describe, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { activityItemsSchema } from 'kehikot-module-protocol'
import { CANT_TELL } from 'kehikot-agent-kit/serve/needs-you'

import { activityRows, movedWord, waitingOf, type Run } from '../live.ts'
import { born, recordedFolder, readPlaces } from '../record.ts'

/*
 * A needs-you item says its place and what it waits for (Jalez/kehikko#561), and a conversation keeps the folder it was
 * started in (protocol 2.117.0): the kit's rules, as this module feeds them. OpenCode's plugin says the permission and
 * its patterns, or the question; when it says none, the item says it can't tell.
 */

const run = (over: Record<string, unknown>): Run =>
  ({ what: 'session', ended: false, state: 'needs-you', id: 'a', settled: 'a', label: 'draft', at: { epic: 'thesis', parts: ['results'], space: ['thesis', 'results', 'tables'], kehikko: { key: '4072c9e5' } }, stateSince: 1000, background: 0, turned: true, seen: false, looking: new Set(), projectPath: '/p', cwd: '/p', ...over }) as unknown as Run

describe('what a session waits for', () => {
  test('the permission OpenCode asked for, and what it would run on, in its own words', () => {
    const said = new URLSearchParams({ tool: 'bash', command: 'git  push\norigin main' })
    const waiting = waitingOf('PermissionRequest', said)
    expect(waiting).toEqual({ permission: { tool: 'bash', command: 'git push origin main' } })
    const [row] = activityRows([run({ waiting })])
    expect(row!.detail).toContain('bash')
    expect(row!.detail).toContain('git push origin main')
    expect(row!.detail).not.toBe(CANT_TELL)
    expect(activityItemsSchema.safeParse([row]).success).toBe(true)
  })

  test('its question, and nothing for a word that is not one of the two', () => {
    expect(waitingOf('AskUser', new URLSearchParams({ question: 'Which table?' }))).toEqual({ question: 'Which table?' })
    expect(waitingOf('AskUser', new URLSearchParams())).toBeNull()
    expect(waitingOf('PermissionRequest', new URLSearchParams({ command: 'ls' }))).toBeNull()
    expect(waitingOf('Stop', new URLSearchParams({ tool: 'bash' }))).toBeNull()
  })

  test('the item names the whole space and says it can’t tell, never a guess at which', () => {
    const [row] = activityRows([run({})])
    expect(row!.place).toEqual({ epic: 'thesis', parts: ['results'], space: ['thesis', 'results', 'tables'], kehikko: '4072c9e5' })
    expect(row!.detail).toBe(CANT_TELL)
    expect(row!.detail).not.toContain('a permission or an answer')
    expect(activityItemsSchema.safeParse([row]).success).toBe(true)
  })
})

describe('the folder a conversation runs in', () => {
  test('is kept at birth and read back; none for one in the project', () => {
    const project = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-opencode-folder-')))
    try {
      const place = { epic: 'thesis', parts: [], kehikko: null }
      born(project, place as never, '11111111-1111-4111-8111-111111111111', null, { folder: '/somewhere/worktree' })
      born(project, place as never, '22222222-2222-4222-8222-222222222222', null, {})
      expect(recordedFolder(project, '11111111-1111-4111-8111-111111111111')).toBe('/somewhere/worktree')
      expect(recordedFolder(project, '22222222-2222-4222-8222-222222222222')).toBeNull()
      const read = readPlaces(project)
      expect(read.ok && read.value.sessions['22222222-2222-4222-8222-222222222222']!.folder).toBeUndefined()
    } finally {
      rmSync(project, { recursive: true, force: true })
    }
  })

  test('a run in its worktree has not moved; one whose project was renamed has', () => {
    expect(movedWord({ projectPath: '/p', cwd: '/p-wt', folder: '/p-wt' }).moved).toBeNull()
    expect(movedWord({ projectPath: '/q', cwd: '/p', folder: null }).moved).toBe('/q')
  })
})
