import { checkConversationRows } from 'kehikot-agent-kit/behaviour/rows'
import { expect, test } from 'bun:test'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROGRAM } from '../program.ts'
import { placeKey } from '../place.ts'
import { assign, attach, detach, note, readPlaces, rename } from '../record.ts'
import { change } from '../recordStorage.ts'

test('rename and remove a historical row without changing the open conversation', () => checkConversationRows({
  project: realpathSync(mkdtempSync(join(tmpdir(), 'conversation-rows-'))),
  target: PROGRAM.newId(), active: PROGRAM.newId(),
  placeKey, assign, attach, detach, note, readPlaces, rename, change, expect,
}))
