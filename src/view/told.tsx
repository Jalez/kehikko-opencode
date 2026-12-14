import { ToldPanel as KitToldPanel } from 'kehikot-agent-kit/page/told'

import { Button } from '@/components/ui/button'

import type { Told } from '../api.ts'

/**
 * "What this conversation was told" (`TOLD` in conversations.ts): the notes the conversation's hooks
 * last gave it, and each change told at a prompt since, exactly as the model got them. The panel is the
 * agent kit's (`kehikot-agent-kit/page/told`), the same in every agent module, drawn with this module's
 * button. Plain text, never markup or a link, whatever a module's words say.
 */

export { TOLD_NOTHING, toldText } from 'kehikot-agent-kit/page/told'

/** The panel over the terminal: the text, and a way to close it. `told` undefined: still being read. */
export function ToldPanel(props: { told: Told | null | undefined; error?: string | null; onClose(): void }) {
  return <KitToldPanel {...props} Button={Button} />
}
