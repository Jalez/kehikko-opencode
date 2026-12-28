import { homedir } from 'node:os'
import { workspaceRules } from 'kehikot-agent-kit/record/workspace'

export { refusedLine } from 'kehikot-agent-kit/record/folders'

// Protect every program's accounts. Only OpenCode also follows the XDG overrides.
export const { extraFolders, foldersIssue, foldersOf, refusedFolders } = workspaceRules(
  () => process.env.HOME || homedir(), process.env,
  ['.claude', { xdg: 'claude' }, '.codex', '.gemini', '.antigravity', '.config/Antigravity', '.vibe', '.opencode', { xdg: 'opencode' }, '.agents'],
  ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'VIBE_HOME', 'VIBE_SESSION_LOGGING__SAVE_DIR', 'OPENCODE_CONFIG_DIR', 'OPENCODE_CONFIG', 'OPENCODE_DB'],
  ['opencode'],
)
