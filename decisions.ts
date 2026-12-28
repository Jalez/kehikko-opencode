import { decisionRows as rows, inboxDecisions as inbox } from 'kehikot-agent-kit/run/decision-commands'
import { ID } from './ids.ts'

export { chatDecision, decisionPriority } from 'kehikot-agent-kit/run/decision-commands'
export const decisionRows = rows.bind(null, ID)
export const inboxDecisions = inbox.bind(null, ID)
