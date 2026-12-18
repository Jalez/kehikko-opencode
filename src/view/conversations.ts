import { hereWords } from 'kehikot-agent-kit/page/conversations'

/**
 * The conversations connected to the kehikko on screen, said in two places: a bar on the page when there
 * are none, and a View menu in the container's header when there are. The rule and the menu are the agent
 * kit's (`kehikot-agent-kit/page/conversations`), the same in every agent module; what is this module's is
 * its words: OpenCode, and the command a person types in it (/kehikot-here).
 */

export * from 'kehikot-agent-kit/page/conversations'

export const { HERE_COMMAND, NONE_CONNECTED, STARTED_HERE, disconnectedLine } = hereWords('OpenCode', '/kehikot-here')
