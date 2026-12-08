import { existsSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, normalize, sep } from 'node:path'

import { settingValueIssue } from 'kehikot-module-protocol'

/**
 * "Other folders sessions may work in": the folders beside a project that its sessions are given as
 * more of their workspace, one `--add-dir <folder>` each. A session runs in its project's folder,
 * and the program asks before it reads a file outside its workspace; a folder listed here is read as
 * the project is. Edits and commands there ask as they do in the project.
 *
 * The person's own list (the setting is `personOnly`), kept in the project's settings file and
 * checked folder by folder (`folderIssue`): an existing directory, never `/`, the home folder or a
 * folder holding it, a wide root, a system folder, or where the person's agents and shell keep
 * their accounts and keys. Pure but for reading whether a folder is there and where it leads; the
 * same file in every agent module, so that what one refuses, all refuse.
 */

export const FOLDERS_KEY = 'folders'

/** Folders that, with everything inside them, are the system's: never a session's workspace. */
const SYSTEM = ['/System', '/Library', '/bin', '/sbin', '/usr', '/etc', '/dev', '/cores', '/Applications', '/private/etc', '/private/var/db', '/private/var/root']
/** Folders too wide to hand over whole, though what is inside them may be fine. */
const WIDE = ['/', '/Users', '/Volumes', '/private', '/private/var', '/var', '/tmp', '/private/tmp', '/opt', '/Network']
/** Folders in the home folder, with everything inside them, that hold the person's keys. */
const KEYS = ['.ssh', '.gnupg', '.aws', '.config/gcloud', '.config/gh', '.kube', '.docker', 'Library']
/**
 * The same for the agent programs there are modules for: each one's home, configuration, data,
 * state and cache, whichever module is asked. A session of one is no reason to read another's account.
 */
const AGENTS = [
  '.claude', '.config/claude', '.local/share/claude', '.local/state/claude', '.cache/claude',
  '.codex',
  '.gemini', '.antigravity', '.config/Antigravity',
  '.vibe',
  '.opencode', '.config/opencode', '.local/share/opencode', '.local/state/opencode', '.cache/opencode',
  '.agents',
]
/** Where those programs keep the same when an environment variable moves it, and the folder in it that is theirs. */
const MOVED = [['CLAUDE_CONFIG_DIR', ''], ['CODEX_HOME', ''], ['VIBE_HOME', ''], ['VIBE_SESSION_LOGGING__SAVE_DIR', ''], ['OPENCODE_CONFIG_DIR', ''], ['OPENCODE_CONFIG', ''], ['OPENCODE_DB', ''], ['XDG_CONFIG_HOME', 'opencode'], ['XDG_DATA_HOME', 'opencode'], ['XDG_STATE_HOME', 'opencode'], ['XDG_CACHE_HOME', 'opencode']] as const

/** Compared without its case on a Mac, whose disk does not tell `~/.Claude` from `~/.claude`. */
const cased = (path: string): string => (process.platform === 'darwin' ? path.toLowerCase() : path)
const within = (path: string, folder: string): boolean => {
  const [at, of] = [cased(path), cased(folder)]
  return at === of || at.startsWith(of.endsWith(sep) ? of : of + sep)
}
const same = (a: string, b: string): boolean => cased(a) === cased(b)
const homeFolder = (): string => normalize(process.env.HOME || homedir())
/** A path as it is kept: normalized, no trailing slash. */
const tidy = (path: string): string => normalize(path).replace(/(.)\/+$/, '$1')

/** Every folder that holds keys or accounts: as it is spelled and, where one is a link, where it leads. Only its own path is looked at, never what is in it. */
function secretsOf(home: string): string[] {
  const moved = MOVED.flatMap(([name, inside]) => {
    const at = process.env[name]?.replace(/^~(?=\/)/, home)
    return at && isAbsolute(at) ? [tidy(inside ? `${at}${sep}${inside}` : at)] : []
  })
  return [...[...KEYS, ...AGENTS].map((one) => `${home}${sep}${one}`), ...moved].flatMap((one) => {
    try {
      const real = realpathSync.native(one)
      return real === one ? [one] : [one, real]
    } catch {
      return [one]
    }
  })
}

/** Why a path cannot be one of the folders, judged by its spelling alone; null when it can. */
function spelledIssue(path: string, home: string): string | null {
  if (!path || !isAbsolute(path)) return `“${path.slice(0, 120)}” is not an absolute path: start it with /.`
  const at = tidy(path)
  if (at === '/') return 'The whole disk cannot be given to a session.'
  if (same(at, home)) return 'Your whole home folder cannot be given to a session: name the folders in it.'
  if (within(home, at)) return `${at} holds your home folder: name the folders you mean instead.`
  if (WIDE.some((one) => same(at, one))) return `${at} is too wide to give a session: name the folders in it you mean.`
  if (SYSTEM.some((one) => within(at, one))) return `${at} is a system folder; sessions are not given those.`
  const secrets = secretsOf(home)
  const inside = secrets.find((one) => within(at, one))
  if (inside) return `${at} is where your ${same(inside, `${home}${sep}Library`) ? 'apps keep their data' : 'keys or accounts are kept'}; sessions are not given it.`
  const held = secrets.find((one) => within(one, at))
  if (held) return `${at} holds ${held}, where your keys or accounts are kept: name the folders you mean instead.`
  return null
}

/**
 * Why `path` cannot be one of the folders, or null. With `exists`, also that it is a directory on
 * this machine now, judged by both its spelling and where it leads (a link to a system folder is
 * that system folder). Without, by its spelling alone: how a saved list is read, so that a folder
 * away for a while is not dropped from the person's list.
 */
export function folderIssue(path: string, options: { exists?: boolean; home?: string } = {}): string | null {
  const home = options.home ?? homeFolder()
  const spelled = spelledIssue(path, home)
  if (spelled || !options.exists) return spelled
  let real: string
  try {
    real = realpathSync.native(path)
    if (!statSync(real).isDirectory()) return `${path} is not a folder.`
  } catch {
    return `There is no folder at ${path}.`
  }
  let realHome = home
  try {
    realHome = realpathSync.native(home)
  } catch {
    /* No home folder on disk: judged by its spelling. */
  }
  return spelledIssue(real, realHome)
}

/** Why `value` cannot be the list of folders, or null: a list of lines, each blank or a folder `folderIssue` takes now. */
export function foldersIssue(value: unknown): string | null {
  const wrong = settingValueIssue({ type: 'list' }, value)
  if (wrong) return `Other folders sessions may work in: ${wrong}.`
  for (const one of value as string[]) {
    if (!one.trim()) continue
    const issue = folderIssue(one.trim(), { exists: true })
    if (issue) return issue
  }
  return null
}

/** The folders off a file: trimmed, each one that could be one by its spelling, in order, once. A folder away for now stays listed. */
export function foldersOf(raw: unknown): string[] {
  if (!Array.isArray(raw) || settingValueIssue({ type: 'list' }, raw) !== null) return []
  const out: string[] = []
  for (const one of raw as string[]) {
    const at = tidy(one.trim())
    if (one.trim() && folderIssue(one.trim()) === null && !out.includes(at)) out.push(at)
  }
  return out
}

/**
 * Why each refused folder on a saved list is refused: one saved before it was, or written into the
 * file by hand. It is never given to a session (`foldersOf`, `extraFolders`), and this is what is
 * said when one starts without it. A folder away for now is not refused, and not here.
 */
export function refusedFolders(raw: unknown): string[] {
  if (!Array.isArray(raw) || settingValueIssue({ type: 'list' }, raw) !== null) return []
  const out: string[] = []
  for (const one of raw as string[]) {
    const at = one.trim()
    if (!at) continue
    const issue = folderIssue(at) ?? (existsSync(at) ? folderIssue(at, { exists: true }) : null)
    if (issue && !out.includes(issue)) out.push(issue)
  }
  return out
}

/** What a session's terminal says when folders on its project's list were not given to it. */
export function refusedLine(refused: readonly string[]): string {
  /* A path is a file's text: nothing in it may act on the terminal. */
  const said = `${refused.length === 1 ? 'One of the other folders sessions may work in was' : 'Some of the other folders sessions may work in were'} left out. ${refused.join(' ')}`.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
  return `\x1b[2m${said}\x1b[0m\r\n`
}

/**
 * The folders a session of `projectPath` is given beside its project, now: each listed folder that
 * is a directory on this machine and passes `folderIssue`, never the project itself or a folder in
 * it (already its workspace). A folder away for now is left out, and given again when it is back.
 */
export function extraFolders(folders: readonly string[], projectPath: string): string[] {
  const project = tidy(projectPath)
  return folders.filter((one) => folderIssue(one, { exists: true }) === null && !within(one, project))
}

/** The arguments for those folders: one `--add-dir` each. */
export const folderFlags = (folders: readonly string[]): string[] => folders.flatMap((one) => ['--add-dir', one])

/** Whether two lists of folders are the same, in order. */
export const sameFolders = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((one, n) => one === b[n])
