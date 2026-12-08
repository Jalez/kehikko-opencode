import { answers as keptAnswers } from 'kehikot-agent-kit/page/answers'

import { ID } from '../../ids.ts'

/**
 * What a person answered about a conversation another process has open ("Open a copy anyway", "Leave
 * it"), by project and conversation, kept across reloads: the agent kit's (`page/answers`), the same in
 * every agent module, under this module's own name.
 */
export const answers = keptAnswers(`${ID}.elsewhere`)
