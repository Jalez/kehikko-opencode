import { inUse, contextLine, compactionRow, requestRows } from 'kehikot-agent-kit/page/context-line'
export { ARMED_MS, type Command } from 'kehikot-agent-kit/page/context-controls'
import { contextWords, costSaid, percentOf, tokensSaid, type Context } from '../../meter.ts'
import { CLEAR_MEANS, COMPACT_MEANS } from './footer.ts'
import { Button } from '@/components/ui/button'

export const CLEAR_ARMED = 'Clear starts this session over as a new conversation. This one is kept: reopen it from the View menu or with /sessions. Press Clear again to clear.'
export const NO_SPLIT = 'How the window splits into instructions, tools and messages is not reported: OpenCode says totals for each answer.'

const number = (value: number) => value.toLocaleString('en-US')

function describe(context: Context) {
  const words = contextWords(context)
  const rows: [string, string][] = [
    ['In use', inUse(context, words.percent, 'not known until the next answer')],
    ['Window', `${number(context.window)} tokens — ${context.windowSure ? 'the model’s window, as OpenCode knows the model' : 'not said yet'}`],
    ['Compacts', `by itself at about ${number(context.compactAt)} (${percentOf(context.compactAt, context.window)}%): OpenCode compacts when the window is full but for the room an answer needs (the compaction setting in your config can change that). This line says “compacts soon” from about ${number(context.warnAt)}`],
  ]
  rows.push(...requestRows(context, 'Last answer', 'none since the last compaction: the figure is from before it'))
  rows.push(['Cost', context.cost ? `${costSaid(context.cost.usd)}, as OpenCode priced this conversation` : 'nothing priced: OpenCode writes 0 for a model it has no price for'])
  rows.push(compactionRow(context.compacted, tokensSaid, 'none heard since it was opened here'))
  return rows
}

export const ContextLine = contextLine<Context>({
  Button, program: 'OpenCode', empty: 'Nothing has been answered in this conversation since it was opened here: the window is counted from the next answer.',
  describe, percentOf, contextWords, tokensSaid, costSaid, CLEAR_ARMED, NO_SPLIT, COMPACT_MEANS, CLEAR_MEANS,
})
