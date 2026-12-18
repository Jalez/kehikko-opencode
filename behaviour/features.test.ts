import { describe, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { runFeatures } from 'kehikot-agent-kit/behaviour/gherkin'
import { placesSteps } from 'kehikot-agent-kit/behaviour/places-steps'

import { OpenCodeWorld } from './world.ts'

/**
 * The hand-written features in this folder, run end to end against the real module (`world.ts`), with the agent
 * kit's shared steps. Fails on a sentence with no definition or more than one, and on a definition no feature uses.
 */
const features = readdirSync(import.meta.dir)
  .filter((name) => name.endsWith('.feature'))
  .sort()
  .map((name) => ({ file: `behaviour/${name}`, text: readFileSync(join(import.meta.dir, name), 'utf8') }))

runFeatures({ features, steps: placesSteps<OpenCodeWorld>(), world: async () => new OpenCodeWorld(), runner: { describe, test } })
