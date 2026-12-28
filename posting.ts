import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { folderResolver, postingFor } from 'kehikot-agent-kit/serve/posting-port'
import { hostOrigins, launchKey } from './doorConfig.ts'

export const postingPort = postingFor({
  home: homedir, // kehikot-storage: allow read-only: the folder ~ names in a command
  env: () => process.env,
  stat, readFile, execFile, hostOrigins, launchKey,
})

export { saidVars } from 'kehikot-agent-kit/serve/posting-port'
export const folderOf = folderResolver(join)
