import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { saidName as kitSaidName } from 'kehikot-agent-kit/serve/names'

/*
 * What an Inbox line calls a conversation: the agent kit's (`kehikot-agent-kit/serve/names`), the same in
 * every agent module. This program's ids, so the piece of one that tells conversations
 * apart is its tail; the branch is read from the folder's `.git` when nothing else says it.
 */

export { WAITING, inboxLabel, isPlaceName, placeName, sessionName } from 'kehikot-agent-kit/serve/names'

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

export function saidName(one: Parameters<typeof kitSaidName>[0]): string {
  return kitSaidName(one, 'tail', branchAt)
}
