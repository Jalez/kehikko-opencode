import { WORK_QUEUE } from 'kehikot-module-protocol'
import { askHost } from 'kehikot-module-protocol/serve'
import type { FindProviders } from 'kehikot-agent-kit/serve/work-queue'

/**
 * The work queue on this computer, as the host names it (protocol 2.81.0): the lookup, its words and the
 * note after a restart are the agent kit's (`kehikot-agent-kit/serve/work-queue`), the same in every agent
 * module, and so is keeping the last one found in a file (`keptAt`, `kehikot-agent-kit/record/work-queue`).
 * What is this module's: asking its host, and where that file is.
 */

export { keptAt } from 'kehikot-agent-kit/record/work-queue'
export { SOME_COMMAND, WORK_QUEUE_FRESH_MS, WorkQueueLookup, heavyRunLine, restartNote, shellQueueSaid, unguardedSaid, type FindProviders } from 'kehikot-agent-kit/serve/work-queue'

/** The host's answer, from this module's server. A host before 2.81.0 provides no services: none. */
export function askedProviders(module: string): FindProviders {
  return async () => {
    const found = await askHost('services.find', { service: WORK_QUEUE }, { module })
    if (found.ok) return found.data.providers
    return found.declined === 'host-too-old' ? [] : null
  }
}
