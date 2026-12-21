import { type DeletePort } from 'kehikot-agent-kit/serve/delete-extra'
import { theRuns } from './live.ts'
import { PROGRAM, databaseFile } from './program.ts'
import { disconnect, ownOf, readPlaces, sessionsAt } from './record.ts'

/**
 * What Delete needs of this module: the record, what is running, and OpenCode's own record of the conversation.
 * Nothing in this module or its docs names an OpenCode command that deletes or archives a session, and this module
 * never writes to OpenCode's database, so the session is left where OpenCode keeps it (its database), and said.
 */
export function deletePort(): DeletePort {
  const entryOf = (projectPath: string, id: string) => {
    const read = readPlaces(projectPath)
    return read.ok && Object.hasOwn(read.value.sessions, id) ? read.value.sessions[id]! : undefined
  }
  const left = async (_projectPath: string, _id: string) => ({ removed: [], left: [databaseFile()] })
  return {
    program: 'OpenCode',
    place(projectPath, key) {
      const read = readPlaces(projectPath)
      if (!read.ok) return null
      return { sessions: sessionsAt(read.value, key), own: ownOf(read.value, key) }
    },
    async title(projectPath, id) {
      const one = entryOf(projectPath, id)
      const kept = theRuns().find(id)?.label || one?.title || one?.label
      if (kept) return kept
      /* Connected from elsewhere: what OpenCode calls it. */
      return (await PROGRAM.sessions(projectPath, [id])).find((said) => said.id === id)?.label ?? ''
    },
    doing(projectPath, id) {
      const state = theRuns().find(id)?.state ?? null
      const one = entryOf(projectPath, id)
      if (state === 'working' || (state === null && (one?.working || one?.stated?.state === 'working'))) return 'working'
      if (state === 'needs-you' || (state === null && one?.stated?.state === 'needs-you')) return 'needs-you'
      return null
    },
    decisionWaiting: (projectPath, id) => Boolean(entryOf(projectPath, id)?.decision),
    wouldForget: left,
    disconnect: (projectPath, id) => {
      const written = disconnect(projectPath, id)
      return written.ok ? { ok: true } : written
    },
    forget: left,
  }
}
