import { describe, expect, test } from 'bun:test'
import { toldReply } from 'kehikot-module-protocol'
import { decisionReply, endReply, type AnswerWay } from '../told.ts'

/* Every answer `tell_finished` gives that is not the protocol's own: one test per branch, by its words. */
describe('what the agent is answered (told.ts)', () => {
  /* Protocol 2.120.0: the Inbox notifies and the person answers in the conversation; nothing is typed in for them. */
  const WAYS: Record<AnswerWay, string[]> = {
    typed: ['answers here, in this conversation', 'ending with the question on its own line'],
    copy: ['answers here, in this conversation'],
    waits: ['answers here, in this conversation'],
    elsewhere: ['runs outside Kehikot', 'answers where it runs'],
    'elsewhere-waits': ['runs outside Kehikot', 'answers where it runs'],
    unreachable: ['belongs to no place', 'ask the question in your reply'],
  }
  for (const [way, words] of Object.entries(WAYS) as [AnswerWay, string[]][]) {
    test(`a decision answered by way of “${way}” says so, and to stop and wait`, () => {
      for (const told of ['now', 'kept', 'turn-end'] as const) {
        const said = decisionReply('Ship it?', told, way)
        expect(said).toContain('“Ship it?”')
        for (const one of words) expect(said).toContain(one)
        expect(said).toMatch(/[Ss]top( now)? and wait/)
        expect(said).not.toContain('is not notified')
        expect(said).not.toMatch(/typed in|from the Inbox|in the Inbox/)
      }
    })
  }

  test('where a decision stands: notified now, once a page is open, when the turn ends, or nowhere', () => {
    expect(decisionReply('Ship it?', 'now', 'typed')).toContain('notified now')
    expect(decisionReply('Ship it?', 'kept', 'typed')).toContain('No page of this project is open in Kehikot now')
    expect(decisionReply('Ship it?', 'turn-end', 'typed')).toContain('When this turn ends')
    /* Recorded nowhere: the one case the person is not notified, and no way back is promised. */
    const nowhere = decisionReply('Ship it?', 'nowhere', 'typed')
    expect(nowhere).toContain('the person is not notified')
    expect(nowhere).not.toContain('typed in')
  })

  test('done and research: said now, once a page is open, by the state instead, or nowhere', () => {
    expect(endReply('done', 'now')).toBe('Noted. The Inbox tells the person the work is finished now.')
    expect(endReply('research-complete', 'now')).toBe('Noted. The person is told “Research complete” in the Inbox now.')
    expect(endReply('done', 'kept')).toContain('once a page of this project is open in Kehikot')
    expect(endReply('done', 'state')).toContain('not these words')
    for (const told of ['now', 'kept', 'state'] as const) expect(endReply('done', told)).not.toContain('is not told')
    expect(endReply('done', 'nowhere')).toContain('the person is not told')
  })

  test('a question is one line, as its item shows it', () => {
    expect(decisionReply('Ship\n it?', 'now', 'typed')).toContain('“Ship it?”')
    expect(decisionReply('x'.repeat(900), 'now', 'typed').length).toBeLessThan(500)
  })

  test('the protocol’s own answer is the one for a conversation that reports and is typed into', () => {
    expect(toldReply({ kind: 'needs-decision', label: 'Ship it?' }, true)).toContain('answers here, in this conversation')
  })
})
