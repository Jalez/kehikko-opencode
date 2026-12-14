import { describe, expect, test } from 'bun:test'
import { DOOR_NAME, EVENT_SOUNDS, holdsLiveSessions, installsSkills, isModuleIcon, known, loadsSkills, manifestSchema, MODULE_ID, moduleFolder, needsOf, PACKAGE_VERSION, partsDeclaration } from 'kehikot-module-protocol'

import { ID, MANIFEST, NOTICES, PREFERRED_PORT } from '../manifest.ts'
import { MANIFEST as SERVED } from '../doors.ts'

describe('the manifest', () => {
  test('is one a host accepts', () => {
    expect(manifestSchema.safeParse(MANIFEST).success).toBe(true)
  })

  test('names this module by an id the protocol accepts, keeping its data under its own folder', () => {
    expect(MODULE_ID.test(ID)).toBe(true)
    expect(MANIFEST.id).toBe(ID)
    expect(moduleFolder(ID)).toBe('opencode')
  })

  test('says a restart ends the sessions it holds, so a host never restarts it on its own account (protocol 2.33.0)', () => {
    expect(MANIFEST.holds).toEqual(['live-sessions'])
    expect(holdsLiveSessions(MANIFEST)).toBe(true)
  })

  test('names the built-in sound "Research complete" plays until the person chooses one (protocol 2.33.0)', () => {
    expect(MANIFEST.events?.find((one) => one.id === 'research-complete')?.sound).toBe('answer')
    expect(EVENT_SOUNDS).toHaveProperty('answer')
  })

  test('declares storage, because this module takes writes on its own origin', () => {
    expect(MANIFEST.declares.storage).toBe(true)
  })

  test('points at doors this module answers', () => {
    expect(MANIFEST.entry).toBe('/app')
    expect(MANIFEST.health).toBe('/healthz')
    expect(MANIFEST.mcp?.url).toBe('/mcp')
  })

  test('prefers a port on the ten-apart grid, clear of the modules that came before it', () => {
    expect(Number.isInteger(PREFERRED_PORT)).toBe(true)
    expect(PREFERRED_PORT % 10).toBe(0)
    /* 7820 to 8000 are taken on this machine. */
    expect(PREFERRED_PORT).toBeGreaterThan(8000)
  })

  test('says how it relates to the parts of an epic: a place is its space, so picks make no other place', () => {
    expect(MANIFEST.reacts ?? []).not.toContain('parts')
    expect(MANIFEST.partless).toBeTruthy()
    expect(partsDeclaration(MANIFEST)).toEqual([])
  })

  test('asks the host to carry a notice, to mark what its sessions are doing and to keep their messages, and takes no prompt', () => {
    expect(MANIFEST.declares.uses).toEqual(['events:emit', 'activity:report', 'agents:message', 'view:expand', 'state:keep', 'services:read', 'steps:record', 'spaces:read', 'content:report'])
    expect(MANIFEST.declares.prompt).toBe(false)
    /* In the protocol's own format, by its name: no module is named, and whatever shows these hears. */
    expect(MANIFEST.extensions.emits).toEqual([NOTICES])
    expect(known(NOTICES)).toBe(true)
    expect(MANIFEST.extensions.consumes).toEqual([])
  })

  test('says it runs agent sessions and loads the kehikko-bound skills into them (protocol 2.21.0)', () => {
    /* Built with 2.21.0 or later, a manifest that does not say so is not routed the skills. */
    expect(MANIFEST.declares.agentSessions).toEqual({ loadsSkills: true, installsSkills: true, skillPrefix: '/' })
    expect(loadsSkills(manifestSchema.parse(MANIFEST))).toBe(true)
    const [major, minor] = PACKAGE_VERSION.split('.').map(Number)
    expect(major! > 2 || (major === 2 && minor! >= 21)).toBe(true)
  })

  test('declares /kehikot-here, and that it installs its skills itself, where OpenCode reads them (protocol 2.23.0)', () => {
    /* The manifest as served: a host shows the skill and, told installsSkills, installs none of it for Claude Code. */
    const served = manifestSchema.parse(SERVED)
    expect(served.declares.skills?.map((one) => one.name)).toEqual(['kehikot-here'])
    expect(served.declares.skills?.[0]?.needs).toBeUndefined()
    expect(installsSkills(served)).toBe(true)
    /* Reading the tree of spaces (`spaces:read`, 2.132.0) for the sub-spaces line is the newest thing it needs of a host: released after a Kehikot that has it. */
    expect(needsOf(SERVED).version).toBe('2.132.0')
  })

  test('has an icon a host draws, and no other module’s', () => {
    expect(isModuleIcon(MANIFEST.icon)).toBe(true)
    expect(MANIFEST.icon).toBe('brand:opencode')
  })

  test('says what its MCP door is to be registered as, in a shape the protocol takes', () => {
    expect(MANIFEST.mcp?.as).toBe('kehikko-opencode')
    expect(DOOR_NAME.test(MANIFEST.mcp?.as ?? '')).toBe(true)
  })

  test('says how a conversation started outside Kehikot is placed, and what to do where that cannot work', () => {
    expect(MANIFEST.services).toMatchObject({ 'agent.delivery': { adopt: 'Type /kehikot-here in it, when it runs in the folder of a project in Kehikot; from any other folder call set_my_place on the kehikko door.' } })
  })
})
