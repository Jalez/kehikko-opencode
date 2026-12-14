import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render } from '@testing-library/react'

import { TOLD, TOLD_LABEL, viewHeader } from '../src/view/conversations.ts'
import { TOLD_NOTHING, ToldPanel } from '../src/view/told.tsx'

/**
 * "What this conversation was told": the notes its hooks last gave it, on screen as plain text. The
 * panel is the agent kit's (`page/told`, whose own tests hold the text and its words never being
 * markup); here, the item in this module's header, and the panel drawn with this module's button.
 */

afterEach(cleanup)

const row = { id: 'ses_11111111111141118111111111111111', label: 'tighten the methods', lastActive: 1, missing: false } as never

describe('the item', () => {
  test('is in the header for the conversation on screen, and not for agents', () => {
    const items = viewHeader({ rows: [row], own: null, viewing: (row as { id: string }).id, now: 2 })
    const item = items.find((one) => one.id === TOLD)
    expect(item).toEqual({ kind: 'run', id: TOLD, label: TOLD_LABEL, icon: 'scroll-text' })
    expect(TOLD_LABEL).toBe('What this conversation was told')
  })

  test('is not there when nothing connected is on screen', () => {
    expect(viewHeader({ rows: [row], own: null, viewing: null, now: 2 }).some((one) => one.id === TOLD)).toBe(false)
  })
})

test('the panel is the kit’s, with this module’s button, and Close closes', () => {
  let closed = 0
  const { container } = render(<ToldPanel told={null} onClose={() => closed++} />)
  expect(container.querySelector('[data-told-text]')!.textContent).toBe(TOLD_NOTHING)
  fireEvent.click(container.querySelector('[data-told-close][data-slot="button"]')!)
  expect(closed).toBe(1)
})
