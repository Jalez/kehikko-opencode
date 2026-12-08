import { inFolders, type FolderCheck } from 'kehikot-agent-kit/serve/folder'
import { taskFolder } from 'kehikot-module-protocol/serve'

import { PROGRAM, type Program } from './program.ts'
import { recordedFolder } from './record.ts'

/*
 * Where a conversation runs (protocol 2.117.0, the kit's `serve/folder`): a task is started in the folder the host
 * sent (the space's worktree), recorded at birth, and every lookup and resume of it is in that folder. The project is
 * the fallback for a conversation recorded with none. The same rule in every agent module.
 */

/** The protocol's check of a folder, bound to the project: a linked worktree of it, by real path, or why not. */
export const checkFolder =
  (projectPath: string): FolderCheck =>
  (folder) => {
    const checked = taskFolder(projectPath, folder)
    return checked.ok ? { ok: true, folder: checked.folder, env: checked.env } : { ok: false, why: checked.why }
  }

/** OpenCode asked about each conversation in the folder its record says it ran in. What a door with no live run uses. */
export const inRecordedFolders = (program: Program = PROGRAM): Program => inFolders(program, recordedFolder)
