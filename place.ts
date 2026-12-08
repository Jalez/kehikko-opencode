/**
 * A place: where a person is standing when they open this module, and what its conversations are filed
 * under in `<project>/.kehikot/opencode/places.json`.
 *
 * The rule is the agent kit's, the same in every agent module (`kehikot-agent-kit/page/place`): a place
 * is filed under its space's instance key (protocol 2.133.0), at any depth, the root included — never
 * the epic and parts, never the kehikko. Every key an older release wrote (`epic=…;parts=…;kehikko=…`)
 * is read as the space it maps to. This file only binds the rule to this module's id.
 *
 * Shared by the page and the server, so it imports nothing but the kit's page code and the id.
 */
import { placeKeys } from 'kehikot-agent-kit/page/place'

import { ID } from './ids.ts'

export { KEHIKKO_KEY, contextSpace, epicPartsOf, isKehikkoKey, kehikkoOf, olderKey, samePlace, sortedParts, spaceOf, type Kehikko, type Place } from 'kehikot-agent-kit/page/place'

export const { placeKey, spaceKey, readPlaceKey, spaceKeyOf } = placeKeys(ID)
