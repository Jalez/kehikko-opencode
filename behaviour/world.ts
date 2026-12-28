import { fixtureModule } from './repositories.ts'
import { TerminalWorld } from 'kehikot-agent-kit/behaviour/place-world'
import { agentMessageSchema, placedGuardsSchema } from 'kehikot-module-protocol'
import { ID } from '../ids.ts'
import { tidy } from '../recordModel.ts'
import { change } from '../recordStorage.ts'
import { Database } from 'bun:sqlite'
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

import type { PlacesWorld } from 'kehikot-agent-kit/behaviour/places-steps'

import { answer, type Listing } from '../doors.ts'
import { placeEntryFor, Runs, TICKET, headless } from '../live.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, databaseFile, type Program } from '../program.ts'
import { type Places, assign, homeOf, born, follow, byToken, passToken, markSession, readPlaces } from '../record.ts'
import { decide } from '../src/view/places.ts'

/**
 * The world of one scenario of `one-conversation.feature`: the real module — its doors (`answer`), its record, its
 * `/kehikot-here` (`here`), its listing and what its page decides to open — with the stand-in `opencode`
 * (`test/stand-in/opencode`) on PATH and a temporary project. A conversation is a row in OpenCode's session database
 * (the scratch one `test/setup.ts` points the module at), written as OpenCode writes it, so the module's own listing
 * finds it. Conversations are named by title in the sentences; this keeps which id each title is.
 *
 * What starts a run is what `startTask` writes once Root's start reached the host door (`born` with the task), and a
 * turn's end is what the module's plugin reports (`markSession`: the state and the working mark).
 */

export class OpenCodeWorld extends TerminalWorld<Listing, Places, Program, ReturnType<Runs['showingIn']>> implements PlacesWorld {
  /** Every world has its own ids: the scratch database outlives a scenario. */
  private readonly tag = `w${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`
  after(undo: () => void): void { this.undo.push(undo) }

  constructor() {
    super({ label: 'OpenCode', ticket: TICKET, answer, decide, placeKey, born, markSession }, {
      readPlaces, change, homeOf, placeEntryFor, assign, follow, passToken, byToken, tidy,
    }, {
      ...fixtureModule.terminal,
      stored: async (project, id) => (await PROGRAM.sessions(project, [id])).some(one => one.id === id),
      install: [join(import.meta.dir, '..', 'test', 'stand-in'), process.env, delimiter, {
        names: ['opencode', 'opencode.ts'], executable: ['opencode'], copyFileSync, chmodSync,
      }],
    })
  }

  /** A new conversation's id, with its record in OpenCode's database: it has been spoken to. */
  conversation(title: string): string {
    this.n += 1
    const id = `ses_${this.tag}${String(this.n).padStart(4, '0')}`
    this.ids.set(title, id)
    const file = databaseFile()
    mkdirSync(dirname(file), { recursive: true })
    const db = new Database(file) // kehikot-storage: allow the stand-in program's own database, under the run's temporary XDG_DATA_HOME (test/setup.ts)
    try {
      db.run('pragma busy_timeout = 5000')
      db.run(`create table if not exists session (id text primary key, project_id text not null, parent_id text, slug text not null, directory text not null, title text not null, version text not null, cost real not null default 0, time_created integer not null, time_updated integer not null, time_archived integer)`)
      db.run(`create table if not exists message (id text primary key, session_id text not null, time_created integer not null, time_updated integer not null, data text not null)`)
      db.run(`create table if not exists part (id text primary key, message_id text not null, session_id text not null, time_created integer not null, time_updated integer not null, data text not null)`)
      const at = Date.now() - (100 - this.n) * 60_000
      db.run('insert into session (id, project_id, slug, directory, title, version, time_created, time_updated) values (?, ?, ?, ?, ?, ?, ?, ?)', [id, 'global', `world-${this.n}`, this.project, title, '1.19.5', at, at])
    } finally {
      db.close()
    }
    return id
  }

  async handoff(from: string, to: string, space: string): Promise<void> {
    const { old, next, token } = this.continuation(from, to, [
        { at: 1, id: 'answered', text: 'Previous?', choices: [], closed: { at: 2, kind: 'answered', answer: 'Yes' } },
        { at: 3, id: 'waiting', text: 'Pending?', choices: ['A', 'B'] },
      ])
    this.must(change(this.project, places => {
      places.sessions[next] = { added: new Date().toISOString(), label: to, lastActive: null, decision: { at: 4, text: 'More?', choices: [] } }
    }))
    this.must(follow(this.project, old, next, { label: to }))
    // Read through the restart parser synchronously, before held writes can flush.
    const disk = this.onDisk()
    const history = disk.sessions[next]?.decisions
    if (disk.sessions[old]?.decisions || disk.sessions[old]?.decision ||
        history?.map(q => q.id).join() !== 'answered,waiting,legacy-4' ||
        history[0]?.closed?.kind !== 'answered' || history[0].closed.answer !== 'Yes' ||
        history[1]?.choices.join() !== 'A,B' || history[1].closed || disk.sessions[next]?.decision?.id !== 'legacy-4') {
      throw new Error('Verified continuation lost decision history')
    }
    this.checkOwner(disk, space, old, next, token)
  }

  async switchOnly(from: string, to: string): Promise<void> {
    const { old, next, token } = this.terminalSwitch(from, to)
    this.must(change(this.project, (places) => {
      places.sessions[old]!.token = token
      places.sessions[old]!.decision = { at: 1, text: 'Private?', choices: ['Yes'] }
    }, true))
    const reply = agentMessageSchema.parse({
      id: 1, at: new Date().toISOString(), from: { module: 'kehikot.inbox', name: 'Inbox', person: true, session: null, place: { epic: null, kehikko: null } },
      to: { session: { module: ID, session: old } }, answers: 'Private?', answerItem: { module: ID, id: `${old}:decision:legacy-1` }, body: 'Yes',
    })
    const program = this.switching()
    const guards = placedGuardsSchema.parse([{ module: 'kehikot.queue', name: 'Queue', guard: {
      id: 'checks', tool: 'shell', match: { commands: ['bun test'] }, action: 'rewrite', rewrite: 'queue {command}', why: 'Queue checks',
    } }])
    const asked = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    let delay = false
    const runs = new Runs({
      program, screen: headless, every: null, watchEvery: null, meterEvery: null,
      host: null, doors: async () => [], posting: async () => ({ action: 'none' }), place: async () => {
        if (delay) {
          asked.resolve()
          await release.promise
        }
        return { doors: [], modules: [], absent: [], everywhere: null, messages: delay ? [reply] : null, messagesMore: 0, guards }
      }, configBase: this.dir('config'),
      spawn: () => ({ pid: 0, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
    })
    const { run, owns, switchTo } = await this.switchViewer<import('../live.ts').Run>(old, to, token, this.running, runs)
    const command = { command: 'bun test' }
    const rewrite = await runs.guard(old, token, command, false)
    if (!rewrite || rewrite === 'unknown' || !('command' in rewrite) || !rewrite.command.includes(`KEHIKOT_PLACE=${token}`)) {
      throw new Error('Expected the original session to receive its guarded rewrite')
    }
    delay = true
    const late = runs.context('UserPromptSubmit', old, token)
    await Promise.race([asked.promise, late.then(() => { throw new Error('No host request to delay') })])
    const extra = this.conversation('Unassigned')
    for (const id of [next, extra]) {
      await switchTo(id)
      if (id === next) {
        release.resolve()
        if (await late) throw new Error('Late context reached a switched terminal')
      }
      const denied = await runs.guard(id, token, command, false)
      if (!denied || denied === 'unknown' || !('action' in denied) || denied.action !== 'deny') throw new Error('Switched chat inherited a cached rewrite')
      if (runs.sessionOf(run.id) === id || runs.taskView(id) || runs.rehome(id, this.place('Auth')) || runs.startedOf(token) || runs.placeOf(token, this.project) ||
          runs.tellFinished(token, 'needs-decision', 'Foreign?') || runs.tellAdopted(token, 'needs-decision', 'Foreign?') ||
          runs.tellVouched(token, 'needs-decision', 'Foreign?', { project: this.project, conversation: old }) ||
          runs.deliver(old, 'Yes', [reply]) || await runs.context('UserPromptSubmit', old, token, 'cancel legacy-1')) {
        throw new Error('Switched terminal used the original chat’s alias, token or decisions')
      }
      runs.received(token, [reply])
      const saved = readPlaces(this.project)
      if (!saved.ok || saved.value.sessions[old]?.decision?.text !== 'Private?' || saved.value.sessions[old]?.decisions ||
          saved.value.sessions[id]?.decision) throw new Error('Switch changed a decision')
      await this.checkSwitched(owns, runs, token, old)
    }
    await this.restoreDelivery(old, extra, owns, switchTo)
  }
}
