import { declaredRows } from 'kehikot-agent-kit/behaviour/module-checks'
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { rowsAdvice } from 'kehikot-module-protocol'

import { rows } from '../dev/rows.ts'

/* `kehikot.rows.json` is what `kehikot-check-rows` reads (protocol 2.70.0); it is written from the real
   header and footer functions by `bun dev/rows.ts`, and must not fall behind them. */
describe('the rows this module declares', () => declaredRows(
  test, (actual, expected) => expect(actual).toEqual(expected),
  () => readFileSync(new URL('../kehikot.rows.json', import.meta.url), 'utf8'), rows, rowsAdvice,
))
