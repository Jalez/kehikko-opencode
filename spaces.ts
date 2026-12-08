import { spaceWords } from 'kehikot-module-protocol'

/**
 * A place in words, as a space (protocol 2.92.0): `space Auth › Login`, `space Auth (sub-spaces Login +
 * Errors)`, `no space`. From the space the host said (`context.space`, its path of steps) when there is
 * one, else from the older `epic` and `parts` — a host before spaces, or a place recorded before them.
 * Shared by the page and the server. Pure.
 */

/** One step of a space's path, and a space off the wire: the agent kit's, the same in every agent module. */
export { readSpace, type SpaceStep } from 'kehikot-agent-kit/page/place'
import type { SpaceStep } from 'kehikot-agent-kit/page/place'

export interface SpacePlace {
  epic: string | null
  parts: readonly string[]
  /** What a person calls each of `parts`, in the same order; an empty string where unknown. */
  partNames?: readonly string[]
  /** The space the host said, root first. Absent from an older host. */
  space?: readonly SpaceStep[]
}

export function placeSpace(place: SpacePlace, options: { ids?: boolean } = {}): string {
  return spaceWords(
    {
      epic: place.epic,
      parts: place.parts.map((id, i) => ({ id, ...(place.partNames?.[i] ? { name: place.partNames[i] } : {}) })),
      space: place.space?.length ? place.space : null,
    },
    { ids: options.ids === true },
  )
}
