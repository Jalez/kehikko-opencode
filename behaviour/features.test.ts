import { decisionSteps } from './decision-steps.ts'
import { describe, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { defineSteps, runFeatures, type StepDefinition } from 'kehikot-agent-kit/behaviour/gherkin'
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
const features = readdirSync(import.meta.dir)
  .filter((name) => name.endsWith('.feature'))
  .sort()
  .map((name) => ({ file: `behaviour/${name}`, text: readFileSync(join(import.meta.dir, name), 'utf8') }))

/* Three worlds, one binding: every sentence of every feature has one definition, of whichever world plays it. */
type World = OpenCodeWorld | SecurityWorld | ProgramWorld
const steps = [...placesSteps<OpenCodeWorld>(), ...defineSteps<OpenCodeWorld>((define) => {
  define('the person replaces the owner of {string} beside a multi-space history', (w, space) => w.scopedReplacement(String(space)))
  define('an old window tries to disconnect the moved chat from {string}', (w, space) => w.staleDetach(String(space)))
  define('the terminal switches from {string} to {string} without a handoff', (w, from, to) => w.switchOnly(String(from), String(to)))
  define('the program carries {string} on as {string} in {string}', (w, from, to, space) => w.handoff(String(from), String(to), String(space)))
  define('the program tries to carry {string} on as {string} across spaces', (w, from, to) => w.conflictingHandoff(String(from), String(to)))
  define('two windows retry {string} after a storage failure and a failed launch', (w, space) => w.failedStart(String(space)))
  define('two windows reopen {string} together after a restart', (w, space) => w.reopenTogether(String(space)))
  define('the person keeps {string} in {string}', (w, title, space) => w.choose(String(space), String(title)))
}), ...decisionSteps, ...usageSteps, ...securitySteps, ...connectionSteps, ...programSteps] as unknown as StepDefinition<World>[]
const catalogue = readFileSync(join(import.meta.dir, '../docs/use-cases.md'), 'utf8')
const known = Array.from(catalogue.matchAll(/^## (UC-[A-Z0-9-]+) /gm), match => match[1]!)
runFeatures<World>({ features, steps, useCases: { known, uncovered: [] }, world: async () => new OpenCodeWorld(), worlds: { program: async () => new ProgramWorld(), security: async () => new SecurityWorld() }, runner: { describe, test } })

describe('the agent-module conformance', () => {
  conformanceHooks()
  runFeatures({ features: [agentConformanceFeature()], steps: conformanceSteps, world: agentConformanceWorld, runner: { describe, test }, timeout: 180_000 })
})
