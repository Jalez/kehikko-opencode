import type { UsageLimit } from 'kehikot-agent-kit/run/usage-limits'

/**
 * OpenCode's usage limits, as the plugin says them (`OutOfUsage`): the shared part is the agent kit's `UsageLimits`.
 *
 * What counts is the reason OpenCode names on a retrying session (`session.status`, `status.action.reason`:
 * `free_tier_limit` or `account_rate_limit`). Any other retry — an overloaded provider, a rate limit of seconds — is
 * not one. It ends at the reset, or at the next answer the conversation gets.
 */

/** What a report says of the limit: met, or (a time) that usage was there then; null for neither. */
export type LimitSaid = { at: number; until: number | null } | number | null

/** When it happened, never later than now; null for anything that is no time. */
function timeOf(said: string | null, now: number): number | null {
  const at = said ? Number(said) : NaN
  return Number.isSafeInteger(at) && at > 0 ? Math.min(at, now) : null
}

/** What an `OutOfUsage` report carries: when, and when it resets (null when OpenCode was not told). Null for a report with no time. */
export function limitSaid(query: { get(name: string): string | null }, now = Date.now()): { at: number; until: number | null } | null {
  const at = timeOf(query.get('at'), now)
  if (at === null) return null
  const until = Number(query.get('until') || NaN)
  return { at, until: Number.isSafeInteger(until) && until > at ? until : null }
}

/** When an answer (`Usage`) that had words in it was finished: proof of usage. Null for one with none, or no time. */
export function answeredAt(query: { get(name: string): string | null }, now = Date.now()): number | null {
  return Number(query.get('output') ?? 0) > 0 ? timeOf(query.get('at'), now) : null
}

/** A limit as the project's record holds it, checked; undefined for anything else. */
export function limitKept(value: unknown): UsageLimit | undefined {
  const { since, until, guessed } = (value ?? {}) as Record<string, unknown>
  if (!Number.isSafeInteger(since) || !Number.isSafeInteger(until) || (until as number) <= (since as number)) return undefined
  return { since: since as number, until: until as number, ...(guessed === true ? { guessed } : {}) }
}

/** The Inbox row's words. */
export const limitWords = (until: number | null): { label: string; detail: string } => ({
  label: 'OpenCode is out of usage',
  detail: until === null ? 'It did not say when the limit resets. It can be tried again in a few minutes.' : `The limit resets ${new Date(until).toLocaleString()}.`,
})
