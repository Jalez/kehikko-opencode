import { describe, expect, test } from 'bun:test'
import { toldReply } from 'kehikot-module-protocol'
import { decisionReply, endReply, type AnswerWay } from '../told.ts'

/* Every answer `tell_finished` gives that is not the protocol's own: one test per branch, by its words. */
describe('what the agent is answered (told.ts)', () => {
  const WAYS: Record<AnswerWay, string[]> = {
    typed: ['is typed in here when it can be'],
    copy: ['typed into the copy of this conversation'],
    waits: ['is not typed in', 'turned off typing', 'read_messages', 'until they prompt you here'],
    elsewhere: ['runs outside Kehikot', 'cannot be typed in where it runs now', 'when the conversation is opened in Kehikot', 'read_messages, with your placeToken'],
    'elsewhere-waits': ['runs outside Kehikot', 'turned off typing', 'is not typed in', 'read_messages, with your placeToken'],
    unreachable: ['cannot reach this conversation', 'belongs to no place', 'by writing here'],
  }
  for (const [way, words] of Object.entries(WAYS) as [AnswerWay, string[]][]) {
    test(`a decision answered by way of “${way}” says so, and to stop and wait`, () => {
      for (const told of ['now', 'kept', 'turn-end'] as const) {
        const said = decisionReply('Ship it?', told, way)
        expect(said).toContain('“Ship it?”')
        for (const one of words) expect(said).toContain(one)
        expect(said).toMatch(/[Ss]top( now)? and wait/)
        expect(said).not.toContain('is not told')
      }
    })
  }

  test('where a decision stands: in the Inbox now, once a page is open, when the turn ends, or nowhere', () => {
    expect(decisionReply('Ship it?', 'now', 'typed')).toContain('is in the person’s Inbox now')
    expect(decisionReply('Ship it?', 'kept', 'typed')).toContain('No page of this project is open in Kehikot now')
    expect(decisionReply('Ship it?', 'turn-end', 'typed')).toContain('When this turn ends')
    /* Recorded nowhere: the one case the person is not told, and no way back is promised. */
    const nowhere = decisionReply('Ship it?', 'nowhere', 'typed')
    expect(nowhere).toContain('the person is not told')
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
    expect(toldReply({ kind: 'needs-decision', label: 'Ship it?' }, true)).toContain('typed in here')
  })
})
