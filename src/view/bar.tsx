import { NoConversationBar as KitNoConversationBar } from 'kehikot-agent-kit/page/no-conversation'

import { Button } from '@/components/ui/button'

import { HERE_COMMAND, NONE_CONNECTED, STARTED_HERE } from './conversations.ts'

/**
 * The one line above the terminal while no conversation is connected to this kehikko
 * (`view/conversations.ts`): the agent kit's bar (`kehikot-agent-kit/page/no-conversation`), the same in
 * every agent module, in this module's words and drawn with its button. With `started`, what is on
 * screen is the new conversation this module started here (`STARTED_HERE`).
 */

export { copyText } from 'kehikot-agent-kit/page/no-conversation'

const WORDS = { command: HERE_COMMAND, none: NONE_CONNECTED, started: STARTED_HERE }

export function NoConversationBar(props: { copy?: (text: string) => Promise<boolean>; started?: boolean }) {
  return <KitNoConversationBar {...props} words={WORDS} Button={Button} />
}
