import { sessionTools } from 'kehikot-agent-kit/serve/session-tools'
import { theRuns } from './live.ts'
import * as manifest from './manifest.ts'
import * as protocol from './doorProtocol.ts'
import { WHERE } from './record.ts'
import { view } from './sessionListing.ts'

export type { Rpc } from 'kehikot-agent-kit/serve/session-tools'
export const mcp = sessionTools(view, theRuns, manifest, protocol, WHERE, {
  messaging: { host: process.env.KEHIKOT_HOST, door: process.env.KEHIKOT_MESSAGE_DOOR },
  adopt: manifest.ADOPT,
  guard: { scope: 'all', blocked: token => theRuns().switchedToken(token), message: 'This terminal switched conversations. Return to the original conversation to use its tools.' },
  details: '`runningElsewhere` is on a session an OpenCode process this module did not start holds open (a '
    + 'terminal, an editor, the OpenCode app): its person is asked before it is opened here. '
    + '`context`, once the session has answered since it was opened here, is how full its context window is: `tokens` of `window` and '
    + '`percent`, as OpenCode itself counts them; about where OpenCode compacts it by itself and `compactsSoon` near '
    + 'there; the model; what it cost, as OpenCode priced it; and how often it was `compacted`. ',
})
