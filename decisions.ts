import { closeDecision, decisionItem, pendingDecisions, type Decision, type DecisionRecord } from 'kehikot-agent-kit/run/decisions'
import { ACTIVITY_LABEL, clip, type ActivityRow } from 'kehikot-agent-kit/run/rows'
import { DECISION_EVENT, turnEnd, turnQuestion, type AgentMessage } from 'kehikot-module-protocol'
import { ID } from './ids.ts'

/** Include closed questions when checking uniqueness so a stale command cannot answer a later one. */
function replyCode(record: DecisionRecord, question: Decision): string {
  const all = record.decisions ?? pendingDecisions(record)
  if (question.id.startsWith('legacy-')) return question.id
  const short = question.id.slice(0, 8)
  return all.some(other => other.id !== question.id && other.id.startsWith(short)) ? question.id : short
}

export function chatDecision(record: DecisionRecord, prompt: string, at: number): string | null {
  const match = /^(reply|cancel|supersede) ([\w.-]+)(?: ([\s\S]+))?$/.exec(prompt.trim())
  if (!match) return null
  const [, action, code, rest] = match
  const pending = pendingDecisions(record)
  const find = (value: string | undefined) => pending.find(one => replyCode(record, one) === value)
  const question = find(code)
  if (!question) return null
  const next = action === 'supersede' && find(rest)
  const changed = action === 'cancel'
    ? !rest && closeDecision(record, question.id, { at, kind: 'cancelled' })
    : action === 'supersede'
      ? next && closeDecision(record, question.id, { at, kind: 'superseded', by: next.id, confirmed: true })
      : closeDecision(record, question.id, { at, kind: 'answered', answer: rest?.trim() ?? '' })
  if (!changed) return null
  return `The person's ${action} command addresses question ${code} ${JSON.stringify(question.text)}` +
    (next ? ` and replaces it with ${rest} ${JSON.stringify(next.text)}` : '')
}

/** Only the host can stamp a person's reply. Never interpret a rendered message or quoted command. */
export function inboxDecisions(record: DecisionRecord, session: string, messages: readonly AgentMessage[], at: number): boolean {
  let changed = false
  for (const { from, to, answerItem, body } of messages) {
    if (!from.person || from.session !== null || answerItem?.module !== ID || to.session?.module !== ID || to.session.session !== session) continue
    const question = pendingDecisions(record).find(one => decisionItem(session, one.id) === answerItem.id)
    if (question && closeDecision(record, question.id, { at, kind: 'answered', answer: body })) changed = true
  }
  return changed
}

/** The host needs affirmative evidence to reject a stale snapshot after a reply.
 * Report recent closures without answer text. Never crowd a pending question out. */
export function decisionRows(entry: DecisionRecord, project: string, session: string, place: ActivityRow['place'], now: number): ActivityRow[] {
  const rows: ActivityRow[] = []
  for (const question of entry.decisions ?? pendingDecisions(entry)) {
    const { closed } = question
    if (closed && now - closed.at >= 24 * 60 * 60 * 1000) continue
    const base = {
      id: decisionItem(session, question.id), project, session,
      label: clip(question.text, ACTIVITY_LABEL), ...(place ? { place } : {}),
    }
    if (closed) {
      rows.push({ ...base, state: 'done', since: closed.at, detail: closed.kind })
      continue
    }
    const end = turnEnd({ told: { kind: DECISION_EVENT, label: question.text, choices: question.choices }, waking: null })
    rows.push({
      ...base, state: 'attention', event: DECISION_EVENT, since: question.at,
      detail: `In chat, type reply ${replyCode(entry, question)} <answer>`,
      question: turnQuestion(end, { module: ID, session })!,
    })
  }
  return rows
}

export function decisionPriority(row: ActivityRow): number {
  if (row.event === DECISION_EVENT) return -1
  return row.state === 'done' && row.id.includes(':decision:') ? 1 : 0
}
