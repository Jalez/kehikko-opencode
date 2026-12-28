import { moduleFeatures } from 'kehikot-agent-kit/behaviour/conformance'
import { attachmentSteps, handoffSteps } from 'kehikot-agent-kit/behaviour/place-world'
import { decisionSteps } from './decision-steps.ts'
import { describe, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { type StepDefinition } from 'kehikot-agent-kit/behaviour/gherkin'
import { placesSteps } from 'kehikot-agent-kit/behaviour/places-steps'
import { agentConformanceFeature, agentConformanceWorld } from 'kehikot-module-protocol/testing'

import { conformanceHooks, conformanceSteps } from './conformance.ts'
import { connectionSteps, ProgramWorld, programSteps } from './program-steps.ts'
import { securitySteps } from './security-steps.ts'
import { SecurityWorld } from './security-world.ts'
import { usageSteps } from './usage-steps.ts'
import { OpenCodeWorld } from './world.ts'

/**
 * The hand-written features in this folder, run end to end against the real module (`world.ts`), with the agent
 * kit's shared steps. Fails on a sentence with no definition or more than one, and on a definition no feature uses.
 *
 * And the protocol's `agent-conformance.feature`, what every agent module promises, with the protocol's own steps
 * given this module's door, runs and stand-in program (`conformance.ts`).
 *
 * The security features (`@world:security`: the launch key, placement, edit guards) are played in `SecurityWorld`, with
 * their own steps.
 */
/* Three worlds, one binding: every sentence of every feature has one definition, of whichever world plays it. */
type World = OpenCodeWorld | SecurityWorld | ProgramWorld
const steps = [...placesSteps<OpenCodeWorld>(), ...attachmentSteps<OpenCodeWorld>(), ...handoffSteps<OpenCodeWorld>(), ...decisionSteps, ...usageSteps, ...securitySteps, ...connectionSteps, ...programSteps] as unknown as StepDefinition<World>[]
moduleFeatures(
  { describe, test }, readdirSync(import.meta.dir), name => readFileSync(join(import.meta.dir, name), 'utf8'), steps,
  { main: OpenCodeWorld, program: ProgramWorld, security: SecurityWorld },
  { hooks: conformanceHooks, feature: agentConformanceFeature, steps: conformanceSteps, world: agentConformanceWorld },
)
