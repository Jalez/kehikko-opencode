import { manualSkillSteps, sessionStepsFor, ProgramScenario, connectionStepsFor, menuStepsFor } from 'kehikot-agent-kit/behaviour/program-steps'
import { permissionOf, sessionFlags, settingsOf } from '../settings.ts'
import { contextOf, emptyGauge, readUsage, usageOf } from '../meter.ts'
import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'

import { placeKey } from '../place.ts'
import { assign, disconnect, ignore, isDetached, ownOf, readPlaces } from '../record.ts'
import type { OpenCodeWorld } from './world.ts'
import { rows } from '../dev/rows.ts'
import { PROGRAM, readPs } from '../program.ts'
import { skillsText } from '../skills.ts'

// CLI arguments and host controls are observable without opening an account.
export class ProgramWorld extends ProgramScenario<(typeof rows)[number]> {
  constructor() { super(rows[0]!) }
}

const startSteps = sessionStepsFor(expect, 'OpenCode', PROGRAM,
  id => PROGRAM.fresh(id, 'Auth'),
  () => [], id => ['--session', id],
)

const launchSteps = defineSteps<ProgramWorld>(step => {
  // Prepare without changing the project
  step("the host requests a read-only launch", w => {
    w.args = PROGRAM.readOnly!()
  })
  step("the launch uses the OpenCode read-only controls", w => {
    expect(w.args).toEqual(['--agent', 'plan'])
  })

  // Follow the turn through a request for help
  step("OpenCode reports activity, a request and the end of the turn", w => {
    w.events = ['UserPromptSubmit', 'PermissionRequest', 'Stop']
  })
  step("the conversation works, needs me and finishes in order", w => {
    expect(w.events.map(event => PROGRAM.signal(event))).toEqual(['working', 'needs-you', 'finished'])
  })
})

const skillAndPromptSteps = defineSteps<ProgramWorld>(step => {

  // Recognise an active terminal without following a session in its brief
  step("OpenCode resumes with a prompt mentioning another session", w => {
    w.text = '42 opencode --session ' + w.id + ' --prompt discuss --session ses_0123456789'
  })
  step("only the resumed conversation is running", w => {
    expect([...readPs(w.text)]).toEqual([[w.id, 42]])
  })
})

const controlSteps = menuStepsFor(rows, '/kehikot-here', expect)

const projectSteps = defineSteps<ProgramWorld>(step => {
  step("a provider and model selected for the project", w => {
    w.text = 'local/coder'
  })
  step("I select the build agent", w => {
    w.args = sessionFlags(settingsOf({ model: w.text, agent: 'build' }))
  })
  step("both choices reach OpenCode", w => {
    expect(w.args).toEqual(['--model', 'local/coder', '--agent', 'build'])
  })

  step("I choose to be asked first", w => {
    w.text = 'ask'
  })
  step("OpenCode prepares its session permissions", w => {
    w.text = JSON.stringify(permissionOf(settingsOf({ approvals: w.text })))
  })
  step("edits and shell commands ask for permission", w => {
    expect(JSON.parse(w.text)).toMatchObject({ edit: 'ask', bash: { '*': 'ask' } })
  })

  step("the plugin reports a hundred thousand token window", w => {
    w.text = 'window=100000'
  })
  step("the response includes cached and fresh tokens", w => {
    w.text += '&input=12000&cacheRead=5000&output=3000'
  })
  step("the context meter shows twenty percent", w => {
    const usage = usageOf(new URLSearchParams(w.text))
    if (!usage) throw Error('Missing token report')
    expect(contextOf(readUsage(emptyGauge(), usage, 1))).toMatchObject({ tokens: 20000, percent: 20 })
  })
})

export const programSteps = [...startSteps, ...manualSkillSteps(expect, '/show-plan', skillsText), ...launchSteps, ...skillAndPromptSteps, ...controlSteps, ...projectSteps]

const auth = { epic: 'auth', parts: [], kehikko: { key: 'k1a2b3c4' }, kehikkoName: 'Development' }

function record(project: string) {
  const result = readPlaces(project)
  if (!result.ok) throw Error(result.error)
  return result.value
}

const ignoreSteps = defineSteps<OpenCodeWorld>(step => {
  step('I try to ignore the own conversation in Auth', w => {
    const id = ownOf(record(w.project), placeKey(auth))
    if (!id) throw Error('Auth has no conversation')
    expect(ignore(w.project, id).ok).toBe(false)
    const places = record(w.project)
    expect(places.sessions[id]?.ignored).toBeUndefined()
    expect(ownOf(places, placeKey(auth))).toBe(id)
  })
})

export const connectionSteps = [...ignoreSteps, ...connectionStepsFor(expect, { readPlaces, ownOf, placeKey, disconnect, isDetached, assign })]
