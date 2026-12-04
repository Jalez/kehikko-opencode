import { useEffect, useState, type MutableRefObject } from 'react'
import { answered, ask } from 'kehikot-module-protocol/client'
import { Cover } from 'kehikot-module-protocol/client/react'
import type { Landed } from 'kehikot-agent-kit/page/land-on'
import { sessionOf } from 'kehikot-agent-kit/page/session-view'

import type { NamedPlace } from '../../record.ts'
import { TerminalView } from './terminal-view.tsx'

/**
 * One conversation on its own: `agent.tasks`' view (protocol 2.88.0), `/app?session=<id>`, which
 * Kehikot frames in a dialog of its own while one of its tasks runs — with no greeting, so no place
 * and no project from the host. The server says where the conversation runs (`/api/tasks/view`),
 * and the view attaches to it like any view of a running session: nothing is started here, and a
 * conversation this module does not run is said, not opened.
 *
 * Protocol 2.121.0: the host also frames it, greeted, in its Spaces Map's side panel, for ANY conversation this module
 * keeps: one the record of the project the greeting names keeps is opened at its place, as the place would. Landing on
 * `go` is the page's (`App`, through `lander`). Typing in the terminal reaches the conversation as ever.
 */

/** The conversation the address names, or null when it names none. */
export function taskSession(search: string): string | null {
  return sessionOf(search, (id) => /^ses_[0-9A-Za-z]{10,64}$/.test(id))
}

interface Where {
  projectPath: string
  projectId: string | null
  place: NamedPlace
}

export function TaskView({
  session,
  theme,
  onDrawn,
  projectPath = null,
  lander,
}: {
  session: string
  theme: 'light' | 'dark'
  onDrawn?: () => void
  /** The project the host's greeting names, whose record is looked in for a conversation not running (2.121.0). */
  projectPath?: string | null
  lander?: MutableRefObject<((question: string | null, live: boolean) => Landed | null) | null>
}) {
  const [where, setWhere] = useState<Where | null | 'asking'>('asking')
  const [why, setWhy] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    void ask<{ view: Where | null }>('./api/tasks/view', { query: { session, ...(projectPath ? { projectPath } : {}) }, ticket: true })
      .then((said) => {
        if (!gone) setWhere(answered(said).view)
      })
      .catch((error: unknown) => {
        if (gone) return
        setWhy(error instanceof Error ? error.message : String(error))
        setWhere(null)
      })
    return () => {
      gone = true
    }
  }, [session, projectPath])

  if (where === 'asking') return <div className="h-full" data-task-view="asking" />
  if (!where) {
    return (
      <div className="flex h-full items-center justify-center p-4" data-task-view="none">
        <Cover state="empty" name="OpenCode">
          {why ?? 'This conversation is not running in OpenCode here, and not kept in this project.'}
        </Cover>
      </div>
    )
  }
  const kehikko = where.place.kehikko
  return (
    <div className="h-full" data-task-view={session}>
      <TerminalView
        theme={theme}
        shown
        onDrawn={onDrawn}
        {...(lander ? { lander } : {})}
        target={{
          what: 'session',
          projectPath: where.projectPath,
          ...(where.projectId ? { projectId: where.projectId } : {}),
          place: { epic: where.place.epic, parts: where.place.parts, kehikko, kehikkoName: where.place.kehikkoName ?? '' },
          session,
        }}
      />
    </div>
  )
}
