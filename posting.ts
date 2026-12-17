import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { judgeAt, type PostingPort } from 'kehikot-agent-kit/serve/posting'
import { launchHeaders } from 'kehikot-module-protocol/serve'

import { hostOrigins, launchKey } from './doorConfig.ts'

/**
 * What the kit's check of a post (`serve/posting`: `gh` and `git push`) needs of this computer. It reads the files a
 * command names and what `git` says of its commits, hands the text to the host, and keeps none of it.
 */

/** The largest file read for a post, and the most `git` may print. */
const READ_MOST = 20 * 1024 * 1024
const GIT_MS = 10_000

export const postingPort = (vars: PostingPort['vars'], env: Record<string, string | undefined> = process.env, ask: typeof fetch = fetch): PostingPort => ({
  home: homedir(), // kehikot-storage: allow read-only: the folder `~` names in a command
  vars,
  read: async (file) => {
    try {
      /* A pipe or a device would be waited on for ever. */
      const there = await stat(file)
      return there.isFile() && there.size <= READ_MOST ? await readFile(file, 'utf8') : null
    } catch {
      return null
    }
  },
  git: (folder, args) =>
    new Promise((done) => {
      execFile('git', [...args], { cwd: folder, timeout: GIT_MS, maxBuffer: READ_MOST, env: { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } as NodeJS.ProcessEnv }, (error, stdout) => done(error ? null : stdout))
    }),
  judge: judgeAt(
    () => hostOrigins(env)[0] ?? null,
    () => ({ ...launchHeaders(launchKey(env)) }),
    ask,
  ),
})

/** The agent's own variables, as its hook says them: absolute paths only, under the names its commands use. */
export function saidVars(query: URLSearchParams): Record<string, string> {
  const said = query.get('tmpdir')
  return said?.startsWith('/') && said.length <= 1024 ? { TMPDIR: said } : {}
}

/** Where a shell call runs: the folder it names itself, else the session's. */
export function folderOf(args: Record<string, unknown>, cwd: string | null): string | null {
  const own = [args.Cwd, args.cwd, args.workdir].find((one): one is string => typeof one === 'string' && one !== '')
  return own === undefined ? cwd : own.startsWith('/') ? own : cwd === null ? null : join(cwd, own)
}
