import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { messageReadResult } from 'kehikot-module-protocol'
import type { DeliverySession } from 'kehikot-module-protocol/serve'

import { deliveryOf } from '../live.ts'

/*
 * The host's knock names the sessions a message was for (protocol 2.162.0). Before, one message to one session made
 * this server ask the host about every session it runs, and the host checked this server's pass behind every ask.
 */

const you = { module: 'm', session: 's', place: { epic: null, parts: [], kehikko: null } }
const sessions: DeliverySession[] = ['a', 'b', 'c', 'd'].map((key) => ({ key, token: `tok-${key}`, own: true, state: 'busy', wake: true, act: false }))

describe('a knock asks about the sessions it names', () => {
  test('thirty messages to one session of four: thirty asks, all about that one', async () => {
    const asked: string[] = []
    const ask = async (_method: string, params: { token: string }) => {
      asked.push(params.token)
      return { ok: true, data: messageReadResult.parse({ messages: [], unread: 0, you }) }
    }
    const runs = { answersOnly: new Set<string>(), deliver: () => true, resumeFor: () => true }
    const delivery = deliveryOf(runs as never, () => {}, () => sessions, ask as never)
    await delivery.tick()
    expect(asked).toHaveLength(4)
    asked.length = 0
    for (let n = 0; n < 30; n += 1) await delivery.tick(['b'])
    expect(asked).toEqual(Array.from({ length: 30 }, () => 'tok-b'))
  })

  test('the deliver route hands the knock’s sessions to the delivery', () => {
    expect(readFileSync(join(import.meta.dir, '..', 'doors.ts'), 'utf8')).toContain('delivery?.tick(knock.sessions)')
  })
})
