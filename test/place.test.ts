import { describe, expect, test } from 'bun:test'

import { instanceKey } from 'kehikot-module-protocol'

import { ID } from '../ids.ts'
import { kehikkoOf, olderKey, placeKey, readPlaceKey, spaceKeyOf } from '../place.ts'

/**
 * The key a conversation is filed under: the agent kit's rule (`kehikot-agent-kit/page/place`, whose own
 * tests hold every spelling), bound to this module's id. These strings are written into people's
 * projects, so what this file pins is a contract.
 */
describe('the key of a place', () => {
  test('is the protocol’s instance key of the space, at any depth, the root included', () => {
    expect(placeKey({ epic: 'thesis', parts: ['methods'], kehikko: { id: 3 }, space: ['thesis', 'methods', 'tables'] })).toBe(`thesis/methods/tables:${ID}`)
    expect(placeKey({ epic: null, parts: [], kehikko: null })).toBe(instanceKey([], ID))
  })

  test('never the kehikko, and picked parts make no other place', () => {
    expect(placeKey({ epic: 'thesis', parts: ['methods'], kehikko: { key: 'wide' } })).toBe(placeKey({ epic: 'thesis', parts: ['methods'], kehikko: { key: 'narrow' } }))
    expect(placeKey({ epic: 'thesis', parts: ['methods', 'results'], kehikko: { id: 3 } })).toBe(`thesis:${ID}`)
  })

  test('every key an older release wrote reads as its space', () => {
    expect(spaceKeyOf('epic=thesis;parts=methods;kehikko=key:4072c9e5')).toBe(`thesis/methods:${ID}`)
    expect(spaceKeyOf('epic=thesis;parts=a+b;kehikko=3')).toBe(`thesis:${ID}`)
    expect(spaceKeyOf('epic=-;parts=-;kehikko=-')).toBe(`:${ID}`)
    expect(readPlaceKey(olderKey({ epic: 'thesis', parts: [], kehikko: { key: '12345678' } }))?.kehikko).toEqual({ key: '12345678' })
  })

  test('another module’s key, or anything unwritten, is not a place', () => {
    for (const not of ['', '__proto__', 'thesis:kehikot.other', 'Thesis:' + ID, 'epic=thesis;parts=b+a;kehikko=3']) expect(readPlaceKey(not)).toBeNull()
  })

  test('what a host named: by key when it sent one, by row number when it did not', () => {
    expect(kehikkoOf({ id: 3, key: '4072c9e5' })).toEqual({ key: '4072c9e5' })
    expect(kehikkoOf({ id: 3, key: 'No' })).toEqual({ id: 3 })
  })
})
