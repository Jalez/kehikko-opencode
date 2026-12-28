import { doorProtocol } from 'kehikot-agent-kit/serve/dispatch'
import { establishBuild } from 'kehikot-module-protocol/serve'
import { theRuns } from './live.ts'
import { MANIFEST as DECLARED, VERSION } from './manifest.ts'
import { hostDoor } from './adopt.ts'
import { isSkillPath, serveFrom, skillDeclarations } from './skills.ts'
import { FOLDERED } from './sessionListing.ts'

export const { MANIFEST, servingAt, ours, MOST_READ, hostCheck, ok, bad } =
  doorProtocol(DECLARED, { serveFrom, skillDeclarations, isSkillPath })

/** What this process is built from, said in the manifest, at `/healthz`, in the page and on every answer. */
/**
 * The routes only Kehikot's own server may call (protocol 2.88.0, adopt.ts): which conversations
 * worked on an item, filing one under a place, and starting one for a task. A door asked before the
 * protocol's, because `vouchHost` reads the request's headers and `answer` is not handed them.
 */
export const HOST_DOOR = hostDoor(() => {
  const runs = theRuns()
  return {
    program: FOLDERED,
    holds: (session) => runs.find(session) !== null,
    sessionOf: (asked) => runs.sessionOf(asked),
    rehome: (session, place) => runs.rehome(session, place),
    told: (projectPath, assigned) => runs.told(projectPath, assigned),
    start: (projectPath, place, brief, title, id, step, prepare, folder, placeless) => runs.startTask(projectPath, place, brief, title, id, step, prepare, folder, placeless),
    stop: (session) => runs.stopTask(session),
  }
})

export const BUILD = establishBuild({ version: VERSION, dir: import.meta.dirname })
