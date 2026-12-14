import type { Listing } from '../../doors.ts'

/** Whether two reads of a place's list say the same: then the one already held is kept, and nothing is drawn again. */
export function sameListing(a: Listing, b: Listing): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

/** Whether the activity list said again is the one already held: then nothing is drawn again for it. */
export function sameItems(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a === b || (a.length === b.length && JSON.stringify(a) === JSON.stringify(b))
}
