import { hereWords, moduleHere, type HereNeeds as Needs, recordedFolder } from 'kehikot-agent-kit/serve/here'

import { freshToken } from './doorConfig.ts'
import { placeOf, projectIdAt, rememberPlaced, type Showing } from './live.ts'
import { ID } from './manifest.ts'
import { placeKey } from './place.ts'
import { placeSpace } from './spaces.ts'
import { folderOfRecord, type Program } from './program.ts'
import * as record from './record.ts'

/**
 * `/kehikot-here`: a person types it in an OpenCode conversation, and that conversation is
 * assigned to the kehikko they have on screen.
 *
 * A conversation started from an OpenCode container does not need it: it is filed under the place
 * it was started at by itself, the same way (`autoFile` in context.ts). `/kehikot-here` is for
 * moving one, or for one carried into this process with OpenCode's own `/sessions`.
 *
 * ## Why the plugin can, where the MCP door cannot
 *
 * OpenCode never tells an MCP server which conversation is calling. A tool of a plugin is handed
 * it: the session's plugin (`plugin/opencode/kehikot.js`) gives OpenCode the tool `kehikot_here`,
 * whose `execute` receives the conversation's own `sessionID`. The skill
 * (`plugin/skills/kehikot-here/SKILL.md`, a `/kehikot-here` command in OpenCode) has the model call
 * that tool once with the person's words, and repeat the answer. The plugin posts
 * `POST /api/here?session=<id>&say=<words>` with its run's secret: no shell, no curl, nothing for
 * the person to approve.
 *
 * ## What the door believes, and what it does not
 *
 * Anything on this machine can reach the door, so the id it is given is a claim. It is believed
 * at once when the post carries the secret of a run this module holds (`vouched`, `Runs.vouch`):
 * the plugin is in that very process, in that run's project. Otherwise only for a conversation an
 * `opencode` process was started on RIGHT NOW (`active` in program.ts), in that conversation's own
 * folder: the folder its record names is the project, and it must be a project the host holds.
 * When that cannot be asked, the record's folder has to be a project this server knows. An id
 * nothing has seen is refused.
 *
 * The target is never guessed: the place a framed page of this module has on screen in that
 * project, with an OpenCode container on the open kehikko (`Runs.showingIn`). None, or more than
 * one, is said with the kehikot to choose from (`kehikko: <key>`), and nothing is written.
 *
 * What it can do is what "Assign here" in the container does: file one conversation under one
 * place of its own project, and make it that place's own when it had none or `own` was said. It
 * starts, ends and types nothing, and what it writes is undone the same way as a press.
 *
 * `/kehikot-here off` is the container's "Disconnect this conversation" for a conversation that is
 * on screen in none (one in an outside terminal): it is taken off every place, and stays off until
 * somebody assigns it again.
 */

export type HereNeeds = Needs<Program, Showing, NodeJS.ProcessEnv> & { vouched?: string | null }

export function here(id: string, say: string, needs: HereNeeds): Promise<string> {
  return moduleHere<record.NamedPlace, record.Places['places'][string], record.Places>(id, say, needs, {
    words: hereWords('/kehikot-here', 'OpenCode', 'an'),
    where: async (one) => needs.vouched ? { folder: needs.vouched } : recordedFolder(one, needs, folderOfRecord),
    module: ID, record, freshToken, projectIdAt, rememberPlaced, placeOf, placeKey, placeSpace,
  })
}
