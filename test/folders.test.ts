import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { extraFolders, folderFlags, folderIssue, foldersIssue, foldersOf, refusedFolders, refusedLine, sameFolders } from '../folders.ts'

/** "Other folders sessions may work in", checked folder by folder (folders.ts). */

const made: string[] = []
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})
const folder = (name = 'repo') => {
  const at = join(realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-folders-'))), name)
  mkdirSync(at, { recursive: true })
  made.push(at)
  return at
}
const HOME = process.env.HOME!

describe('which folders a session may be given', () => {
  test('an existing folder is taken, and a blank line is nothing', () => {
    const ok = folder()
    expect(folderIssue(ok, { exists: true })).toBeNull()
    expect(foldersIssue([ok, '  '])).toBeNull()
    expect(foldersIssue([])).toBeNull()
  })

  test('the disk, the home folder, a folder holding it and wide roots are refused with a sentence', () => {
    expect(folderIssue('/', { exists: true })).toContain('whole disk')
    expect(folderIssue(HOME, { exists: true })).toContain('home folder')
    expect(folderIssue(`${HOME}/`, { exists: true })).toContain('home folder')
    expect(folderIssue(join(HOME, '..'), { exists: true })).toContain('holds your home folder')
    for (const one of ['/Users', '/Volumes', '/var', '/tmp']) expect(folderIssue(one, { exists: true })).not.toBeNull()
  })

  test('system folders and where accounts and keys are kept are refused, with everything in them', () => {
    for (const one of ['/System/Library', '/usr/bin', '/etc', '/Library/Preferences', '/Applications']) expect(folderIssue(one, { exists: true })).toContain('system folder')
    for (const one of ['.claude', '.codex', '.gemini', '.ssh/keys', '.aws', 'Library/Keychains']) expect(folderIssue(join(HOME, one), { exists: true })).toContain('sessions are not given it')
  })

  test('a path that is not absolute, not there or not a folder is refused', () => {
    const ok = folder()
    expect(folderIssue('relative/path', { exists: true })).toContain('not an absolute path')
    expect(folderIssue(join(ok, 'not-there'), { exists: true })).toContain('There is no folder')
    const file = join(ok, 'a-file')
    writeFileSync(file, 'x')
    expect(folderIssue(file, { exists: true })).toContain('not a folder')
    expect(foldersIssue([ok, '/'])).toContain('whole disk')
    expect(foldersIssue('not a list')).not.toBeNull()
    expect(foldersIssue([ok, 7])).not.toBeNull()
  })

  test('where every agent program keeps its account, settings and data is refused, with everything in it', () => {
    const agents = ['.config/gh', '.claude', '.config/claude', '.local/share/claude', '.codex', '.gemini', '.antigravity', '.vibe', '.opencode', '.config/opencode', '.local/share/opencode', '.local/state/opencode', '.cache/opencode', '.agents']
    for (const one of agents) {
      expect(folderIssue(join(HOME, one), { exists: true })).toContain('sessions are not given it')
      expect(folderIssue(join(HOME, one, 'inside'), { exists: true })).toContain('sessions are not given it')
    }
  })

  test('a folder that holds one of them is refused, and one beside it is not', () => {
    mkdirSync(join(HOME, '.config', 'other'), { recursive: true })
    for (const one of ['.config', '.local', '.local/share', '.cache']) expect(folderIssue(join(HOME, one), { exists: true })).toContain('where your keys or accounts are kept: name the folders you mean')
    expect(folderIssue(join(HOME, '.config', 'other'), { exists: true })).toBeNull()
    rmSync(join(HOME, '.config'), { recursive: true })
  })

  test('one an environment variable moved is refused where it is', () => {
    const at = folder('moved')
    for (const [name, value] of [['CLAUDE_CONFIG_DIR', at], ['CODEX_HOME', at], ['VIBE_HOME', at], ['OPENCODE_CONFIG_DIR', at], ['XDG_DATA_HOME', join(at, '..')]] as const) {
      const was = process.env[name]
      if (name === 'XDG_DATA_HOME') mkdirSync(join(at, '..', 'opencode'))
      const asked = name === 'XDG_DATA_HOME' ? join(at, '..', 'opencode') : at
      expect(folderIssue(asked, { exists: true })).toBeNull()
      try {
        process.env[name] = value
        expect(folderIssue(asked, { exists: true })).toContain('sessions are not given it')
      } finally {
        if (was === undefined) delete process.env[name]
        else process.env[name] = was
      }
    }
  })

  test('a file or a folder a variable names under the home folder’s sign is refused with the folder that holds it', () => {
    const home = folder('home')
    mkdirSync(join(home, 'work', 'vibe'), { recursive: true })
    mkdirSync(join(home, 'data'))
    expect(folderIssue(join(home, 'work'), { exists: true, home })).toBeNull()
    expect(folderIssue(join(home, 'data'), { exists: true, home })).toBeNull()
    try {
      process.env.VIBE_SESSION_LOGGING__SAVE_DIR = '~/work/vibe'
      process.env.OPENCODE_DB = join(home, 'data', 'opencode.db')
      expect(folderIssue(join(home, 'work'), { exists: true, home })).toContain('where your keys or accounts are kept')
      expect(folderIssue(join(home, 'data'), { exists: true, home })).toContain('where your keys or accounts are kept')
    } finally {
      delete process.env.VIBE_SESSION_LOGGING__SAVE_DIR
      delete process.env.OPENCODE_DB
    }
  })

  test('a link to one, a link that is one, and another spelling of its letters are refused all the same', () => {
    const real = folder('dotfiles')
    const home = folder('home')
    mkdirSync(join(home, '.codex'))
    symlinkSync(real, join(home, '.vibe'))
    const link = join(folder('links'), 'work')
    symlinkSync(join(home, '.codex'), link)
    expect(folderIssue(link, { exists: true, home })).toContain('sessions are not given it')
    expect(folderIssue(real, { exists: true, home })).toContain('sessions are not given it')
    if (process.platform === 'darwin') {
      expect(folderIssue(join(home, '.Codex'), { exists: true, home })).toContain('sessions are not given it')
      expect(folderIssue(join(home, '.Codex'), { home })).toContain('sessions are not given it')
    }
    /* A home folder that is itself a link, asked for by where it really is. */
    const linked = join(folder('links'), 'home')
    symlinkSync(home, linked)
    expect(folderIssue(join(home, '.codex'), { exists: true, home: linked })).toContain('sessions are not given it')
    /* And the home folder itself, asked for so, when none of those folders is in it to give it away. */
    const bare = folder('bare')
    const linkedBare = join(folder('links'), 'bare')
    symlinkSync(bare, linkedBare)
    expect(folderIssue(bare, { exists: true, home: linkedBare })).toContain('home folder')
  })

  test('a link is judged by where it leads', () => {
    const link = join(folder('links'), 'to-etc')
    symlinkSync('/etc', link)
    expect(folderIssue(link, { exists: true })).toContain('system folder')
  })
})

describe('the list as kept, and what a session is given', () => {
  test('read off a file: tidied, once each, refused spellings dropped, a folder away for now kept', () => {
    const here = folder('here')
    const away = join(here, '..', 'away')
    expect(foldersOf([` ${here}/ `, here, away, '/', HOME, 'x', ''])).toEqual([here, away])
    expect(foldersOf('nope')).toEqual([])
    expect(foldersOf([here, 7])).toEqual([])
  })

  test('a folder away for now is not given until it is back; the project and folders in it are never added again', () => {
    const project = folder('project')
    const here = folder('here')
    const away = join(here, '..', 'away')
    mkdirSync(join(project, 'sub'))
    expect(extraFolders([here, away, project, join(project, 'sub')], project)).toEqual([here])
    mkdirSync(away)
    expect(extraFolders([here, away], project)).toEqual([here, away])
  })

  test('a refused folder saved before is never given, and is said with why; one away for now is not', () => {
    const here = folder('here')
    const link = join(folder('links'), 'to-etc')
    symlinkSync('/etc', link)
    const saved = [here, join(HOME, '.vibe'), link, join(here, '..', 'away'), '']
    expect(extraFolders(foldersOf(saved), folder('project'))).toEqual([here])
    const refused = refusedFolders(saved)
    expect(refused).toHaveLength(2)
    expect(refused[0]).toBe(`${join(HOME, '.vibe')} is where your keys or accounts are kept; sessions are not given it.`)
    expect(refused[1]).toContain('system folder')
    expect(refusedLine(refused)).toContain('left out')
    expect(refusedLine(['/a\u001b]0;x\u0007 is refused.'])).not.toContain('\u001b]')
    expect(refusedFolders('nope')).toEqual([])
  })

  test('each folder is one more --add-dir', () => {
    expect(folderFlags(['/a/one', '/b/two'])).toEqual(['--add-dir', '/a/one', '--add-dir', '/b/two'])
    expect(folderFlags([])).toEqual([])
    expect(sameFolders(['/a'], ['/a'])).toBe(true)
    expect(sameFolders(['/a', '/b'], ['/b', '/a'])).toBe(false)
  })
})
