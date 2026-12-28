import { adoption, agentManifest, conversationHelp, DELIVER_PATH, terminalGuidance } from 'kehikot-agent-kit/serve/module'
import pkg from './package.json'
import { SETTINGS } from './settings.ts'
import { EVENTS } from './events.ts'
import { ID, NOTICES } from './ids.ts'
import intro from './intro.json'

export { ID, NOTICES, DELIVER_PATH }
export const VERSION: string = pkg.version
export const PREFERRED_PORT = 8130
export const ADOPT = adoption('/')
export const HELP = conversationHelp('OpenCode', '/')

export const MANIFEST = agentManifest({
  id: ID, version: VERSION, intro, notices: NOTICES, events: EVENTS, settings: SETTINGS, help: HELP,
  name: 'OpenCode', display: 'OpenCode', program: 'OpenCode', icon: 'brand:opencode',
  summary: 'A terminal holding the OpenCode session that belongs to this space and this kehikko.',
  agentSays: 'The person keeps an OpenCode session for each place here. Call `sessions` before starting work one of them may already hold; you cannot type into one.',
  guidance: terminalGuidance('an OpenCode CLI'),
  agentSessions: { loadsSkills: true, installsSkills: true, skillPrefix: '/' },
  reads: 'OpenCode runs the plan agent with editing and every shell command denied in its own session configuration, for its subagents too, on every start and resume; its Kehikot doors list it only tools that read.',
  delivery: { name: 'OpenCode', program: 'OpenCode' },
  adopt: ADOPT,
})
