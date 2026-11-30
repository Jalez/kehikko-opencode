import { readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

/*
 * What an Inbox line calls a conversation, the same in every agent module: its own name, else what
 * tells it from every other one — its folder and branch, the end of its id, when it started. Never
 * only a word for what kind of thing it is: several of those are rows nobody can tell apart.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A moment, short: `30 Nov 10:43`. */
const moment = (at: number): string => {
  const then = new Date(at)
  return `${then.getDate()} ${MONTHS[then.getMonth()]} ${String(then.getHours()).padStart(2, '0')}:${String(then.getMinutes()).padStart(2, '0')}`
}

/** The branch a folder is on, as its `.git` says (a worktree's is a file naming another folder); '' for none, or a detached one. */
export function branchAt(folder: string): string {
  try {
    const git = join(folder, '.git')
    const dir = statSync(git).isFile() ? resolve(folder, /^gitdir: (.+)$/m.exec(readFileSync(git, 'utf8'))?.[1]?.trim() ?? '') : git
    return /^ref: refs\/heads\/(.+)$/m.exec(readFileSync(join(dir, 'HEAD'), 'utf8'))?.[1]?.trim() ?? ''
  } catch {
    return ''
  }
}

/** The group of the rows that only wait, each for its own conversation, for a host to show as one with a count. */
export const WAITING = 'waiting'

export function saidName(one: { label: string; projectPath: string; id: string; started?: number | null | undefined }): string {
  const own = one.label.replace(/\s+/g, ' ').trim()
  if (own) return own
  const folder = one.projectPath || ''
  const branch = folder ? branchAt(folder) : ''
  const started = one.started
  return [
    [basename(folder), branch ? `(${branch})` : ''].filter(Boolean).join(' '),
    /* Its end: the head of an id made from the time is the same for all that started in one minute. */
    one.id.slice(-8),
    typeof started === 'number' && Number.isFinite(started) && started > 0 ? `started ${moment(started)}` : '',
  ].filter(Boolean).join(' · ')
}
