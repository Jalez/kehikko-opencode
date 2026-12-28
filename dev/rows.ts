import { writeFileSync } from 'node:fs'
import { conversationRows } from 'kehikot-agent-kit/behaviour/rows'
import { footerItems } from '../src/view/footer.ts'

export const rows = conversationRows(footerItems, [], { context: null, ready: null, said: null })

if (import.meta.main) {
  writeFileSync(new URL('../kehikot.rows.json', import.meta.url), `${JSON.stringify(rows, null, 2)}\n`)
  console.log(`kehikot.rows.json: ${rows.length} states`)
}
