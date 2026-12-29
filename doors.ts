import { hostVouches } from 'kehikot-module-protocol/serve'
import { dispatch, hereDoor, deleteOther, projectSettings } from 'kehikot-agent-kit/serve/dispatch'
import { saidVars } from './posting.ts'
import { SETTINGS, SETTINGS_FILE, settingIssue } from './settings.ts'
import { waitingOf, TICKET, theRuns } from './live.ts'
import { DELIVER_PATH, ID, VERSION } from './manifest.ts'
import { isKehikkoKey, readPlaceKey } from './place.ts'
import { PROGRAM } from './program.ts'
import { PLACE_TOKEN, WHERE, assign, detach, rename, projectRoot, readSettings, rekey, writeSettings } from './record.ts'
import { here } from './here.ts'
import { skillAt } from './skills.ts'
import { answeredAt, limitSaid } from './usage.ts'
import { usageOf } from './meter.ts'
import { hostCheck, ok, bad } from './doorProtocol.ts'
import { mcp } from './sessionTools.ts'
import { FOLDERED, listing } from './sessionListing.ts'
import { deletePort } from './sessionDeletion.ts'
export { type Row, type Listing, contextSaid, runOf, ordered, listing, lookedIn } from './sessionListing.ts'
export { MANIFEST, servingAt, ours, MOST_READ, hostCheck, HOST_DOOR, BUILD } from './doorProtocol.ts'
export { deletePort } from './sessionDeletion.ts'
export { TICKET }

const { settings, save } = projectSettings({
  ID, TICKET, SETTINGS, SETTINGS_FILE, projectRoot, hostCheck, readSettings, writeSettings, settingIssue, theRuns,
  vouch: (pass, about) => hostVouches(pass, about, { env: process.env }),
  empty: 'say which setting changes: resumeCutOff, model, agent or approvals',
})

export const { answer, stream } = dispatch({
  ID, VERSION, WHERE, TICKET, PLACE_TOKEN, DELIVER_PATH, settings, skillAt, mcp,
  theRuns, saidVars, listing, isKehikkoKey, rekey, readSettings, projectRoot,
  isId: id => PROGRAM.isId(id), readPlaceKey, assign, detach, rename,
  validateReplacement: true, refreshOnDetach: true,
  deleteConversation: deleteOther(deletePort),

  here: hereDoor({ program: FOLDERED, here, theRuns, hostCheck, vouch: (session, ticket) => theRuns().vouch(session, ticket) }),

  state({ session, ticket, event, thread, agent, query }) {
    return theRuns().heard(session, ticket, event, thread,
      agent ? { ...agent, task: query.get('task')?.slice(0, 300) ?? null } : null,
      event === 'Usage' ? usageOf(query) : null, waitingOf(event, query), event === 'OutOfUsage' ? limitSaid(query) : event === 'Usage' ? answeredAt(query) : null)
  },

  async context(query, body, ticket) {
    return theRuns().context(query.get('event') ?? '', (query.get('session') ?? '').slice(0, 68), ticket, typeof body?.prompt === 'string' ? body.prompt : undefined)
  },

  deliver: async (project, knock) => {
    /* A session in a turn asks at its next tool call (#558); one at its prompt is typed to, as before. */
    const root = projectRoot(project)
    theRuns().between.knocked(root.ok ? root.value : project)
    /* Only the sessions the knock names are asked about (protocol 2.162.0); none named, every one. */
    return (await theRuns().delivery?.tick(knock.sessions)) ?? 0
  },

  async pageDoor(method, path, query, body, ticket) {
    if (path === '/api/tasks/view' && method === 'GET') {
      const id = (query.get('session') ?? '').slice(0, 64)
      if (!PROGRAM.isId(id)) return bad('that is not a session id')
      return ok({ ok: true, view: theRuns().taskView(id, query.get('projectPath') || null) })
    }
    return save(method, path, query, body, ticket)
  },
})
