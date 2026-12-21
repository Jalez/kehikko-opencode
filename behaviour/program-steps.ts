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
export class ProgramWorld {
  id = ''
  args: string[] = []
  events: string[] = []
  controls: (typeof rows)[number] = rows[0]!
  text = ''
  async end() {
    this.events.length = 0
    this.args.length = 0
  }
}

const launchSteps = defineSteps<ProgramWorld>(step => {
  // Start and resume the selected conversation
  step("a new OpenCode conversation", w => {
    w.id = PROGRAM.newId()
    expect(PROGRAM.isId(w.id)).toBe(true)
  })
  step("I start Auth", w => {
    w.args = PROGRAM.fresh(w.id, 'Auth')
  })
  step("the initial launch uses the OpenCode start arguments", w => {
    expect(w.args).toEqual([])
  })
  step("I reopen the recorded conversation", w => {
    w.args = PROGRAM.resume(w.id, 'Auth')
  })
  step("the launch selects its exact session", w => {
    expect(w.args).toEqual(['--session', w.id])
  })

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
  // Read the invocation rule for a manual skill
  step("a module offers a manual skill", w => {
    w.text = 'show-plan'
  })
  step("the session notes list it", w => {
    w.text = skillsText([{ name: w.text, description: 'Read the plan', implicit: false, state: 'callable', by: 'Plans', module: 'plans' }])!
  })
  step("I see the command and who may invoke it", w => {
    expect(w.text).toContain('/show-plan')
    expect(w.text).toContain('Read the plan Only when the person types it.')
  })

  // Recognise an active terminal without following a session in its brief
  step("OpenCode resumes with a prompt mentioning another session", w => {
    w.text = '42 opencode --session ' + w.id + ' --prompt discuss --session ses_0123456789'
  })
  step("only the resumed conversation is running", w => {
    expect([...readPs(w.text)]).toEqual([[w.id, 42]])
  })
})

const controlSteps = defineSteps<ProgramWorld>(step => {
  // Choose another conversation and control context
  step("the introduction is open beside a build conversation", w => {
    w.controls = rows[0]!
  })
  step("I inspect the conversation menu", w => {
    const menu = w.controls.header.find(item => item.id === 'conversation')
    if (menu?.kind !== 'switch') throw Error('Missing chooser')
    w.args = menu.options.map(option => option.label)
  })
  step("I can switch, start or disconnect and inspect the notes", w => {
    expect(w.args).toEqual(['Write the intro', 'Fix the build', 'New conversation', 'Disconnect this conversation'])
    expect(w.controls.header).toContainEqual(expect.objectContaining({ id: 'told' }))
  })
  step("I can compact while clearing requires confirmation", w => {
    expect(w.controls.footer).toContainEqual(expect.objectContaining({ id: 'compact' }))
    expect(w.controls.footer).toContainEqual(expect.objectContaining({ id: 'clear', confirm: true }))
  })

  // Connect an unplaced conversation
  step("a new conversation, not connected yet", w => {
    w.controls = rows.find(row => row.name === 'a new conversation, not connected yet')!
  })
  step("I inspect the footer", w => {
    w.args = w.controls.footer.map(item => item.id)
  })
  step("the footer offers copy-here", w => {
    expect(w.controls.footer.find(item => item.id === 'copy-here')).toMatchObject({ copy: { plain: '/kehikot-here' } })
  })

  // Recover after the project moves
  step("the session ended, its folder renamed", w => {
    w.controls = rows.find(row => row.name === 'the session ended, its folder renamed')!
  })
  step("the footer offers restart-moved and dismiss-moved and resume", w => {
    expect(w.args).toEqual(expect.arrayContaining(["restart-moved", "dismiss-moved", "resume"]))
  })

  // Inspect a failed installation and retry
  step("nothing connected, the program missing", w => {
    w.controls = rows.find(row => row.name === 'nothing connected, the program missing')!
  })
  step("the footer offers install-log and try-again", w => {
    expect(w.args).toEqual(expect.arrayContaining(["install-log", "try-again"]))
  })
})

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

export const programSteps = [...launchSteps, ...skillAndPromptSteps, ...controlSteps, ...projectSteps]

const auth = { epic: 'auth', parts: [], kehikko: { key: 'k1a2b3c4' }, kehikkoName: 'Development' }

function record(project: string) {
  const result = readPlaces(project)
  if (!result.ok) throw Error(result.error)
  return result.value
}

export const connectionSteps = defineSteps<OpenCodeWorld>(step => {
  step('I try to ignore the own conversation in Auth', w => {
    const id = ownOf(record(w.project), placeKey(auth))
    if (!id) throw Error('Auth has no conversation')
    expect(ignore(w.project, id).ok).toBe(false)
    const places = record(w.project)
    expect(places.sessions[id]?.ignored).toBeUndefined()
    expect(ownOf(places, placeKey(auth))).toBe(id)
  })
  step('I disconnect the own conversation in Auth', w => {
    const id = ownOf(record(w.project), placeKey(auth))
    if (!id) throw Error('Auth has no conversation')
    const result = disconnect(w.project, id)
    if (!result.ok) throw Error(result.error)
  })
  step('Auth has no owner and the disconnected session is kept', w => {
    const places = record(w.project)
    expect(ownOf(places, placeKey(auth))).toBeNull()
    expect(Object.keys(places.sessions).filter(id => isDetached(places, id))).toHaveLength(1)
  })
  step('I reconnect the detached session as the own conversation', w => {
    const places = record(w.project)
    const id = Object.keys(places.sessions).find(id => isDetached(places, id))
    if (!id) throw Error('Missing detached conversation')
    const result = assign(w.project, auth, id, { own: true })
    if (!result.ok) throw Error(result.error)
    expect(isDetached(result.value, id)).toBe(false)
  })
})
