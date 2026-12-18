import { homedir } from 'node:os'

import { folderRules } from 'kehikot-agent-kit/record/folders'

/**
 * "Other folders sessions may work in": the folders beside a project that its sessions are given as
 * more of their workspace, in its config (`live.ts`). The rules for the list are the agent kit's
 * (`kehikot-agent-kit/record/folders`), the same in every agent module, so that what one refuses, all
 * refuse. What is this module's: the machine they are judged on (the home folder and the environment),
 * and the agent programs' account folders, which the kit names none of.
 */

/**
 * The folders of the agent programs there are modules for, in the home folder: each one's home, configuration, data,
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

export const { extraFolders, foldersIssue, foldersOf, refusedFolders } = folderRules({
  home: () => process.env.HOME || homedir(),
  env: process.env,
  accounts: AGENTS,
  moved: MOVED,
})

export { refusedLine } from 'kehikot-agent-kit/record/folders'
