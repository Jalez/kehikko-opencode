import { retainedRecord, sessionDeletion } from 'kehikot-agent-kit/serve/session-deletion'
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
  return sessionDeletion({
    program: 'OpenCode',
    readPlaces, sessionsAt, ownOf,
    find: id => theRuns().find(id),
    sessions: (path, ids) => PROGRAM.sessions(path, ids),
    disconnect,
    ...retainedRecord(() => [databaseFile()]),
  })
}
