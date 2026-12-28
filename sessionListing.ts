import { sessionListing, type Row as SessionRow, type Listing as SessionList } from 'kehikot-agent-kit/serve/session-listing'
import * as live from './live.ts'
import * as program from './program.ts'
import * as record from './record.ts'
import * as keys from './place.ts'
import * as meter from './meter.ts'
import { inRecordedFolders } from './runFolder.ts'
import { placeSpace } from './spaces.ts'

export { runOf, DOING } from 'kehikot-agent-kit/serve/session-listing'
export type Row = SessionRow<meter.Context>
export type Listing = SessionList<meter.Context>

export const view = sessionListing<live.Run, program.Recorded, meter.Context, live.Runs, program.Program>(
  live, program, record, keys, inRecordedFolders(program.PROGRAM), placeSpace, meter, {
    windowField: 'windowFromOpenCode',
    visible: run => !run.switchedTo,
    title: (runs, id, one, kept) => runs.titled(id, one, kept),
  },
)
export const { FOLDERED, contextSaid, besides, ordered, listing, lookedIn } = view
