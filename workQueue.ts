import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { WORK_QUEUE, type WorkQueue } from 'kehikot-module-protocol'
import { askHost } from 'kehikot-module-protocol/serve'
import { readWorkQueue, type FindProviders, type KeptWorkQueue } from 'kehikot-agent-kit/serve/work-queue'

/**
 * The work queue on this computer, as the host names it (protocol 2.81.0): the lookup, its words and the
 * note after a restart are the agent kit's (`kehikot-agent-kit/serve/work-queue`), the same in every agent
 * module. What is this module's: asking its host, and the file the last one found is kept in, so a process
 * that starts while the host is still away still knows it for the note after a restart.
 */

export { SOME_COMMAND, WORK_QUEUE_FRESH_MS, WorkQueueLookup, heavyRunLine, restartNote, shellQueueSaid, unguardedSaid, type FindProviders } from 'kehikot-agent-kit/serve/work-queue'

/** The host's answer, from this module's server. A host before 2.81.0 provides no services: none. */
export function askedProviders(module: string): FindProviders {
  return async () => {
    const found = await askHost('services.find', { service: WORK_QUEUE }, { module })
    if (found.ok) return found.data.providers
    return found.declined === 'host-too-old' ? [] : null
  }
}

/** The work queue kept on disk; null when none is, or it does not parse. Never throws. */
export function readKeptWorkQueue(file: string): WorkQueue | null {
  try {
    return readWorkQueue(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return null
  }
}

/** The work queue kept in `file`, for the lookup: read at start, written when it changes; kept in memory only when the write fails. */
export function keptAt(file: string): KeptWorkQueue {
  return {
    read: () => readKeptWorkQueue(file),
    write: (queue) => {
      try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
        const temporary = `${file}.${process.pid}.tmp`
        writeFileSync(temporary, JSON.stringify(queue), { mode: 0o600 })
        renameSync(temporary, file)
      } catch {
        /* Kept in memory only. */
      }
    },
  }
}
