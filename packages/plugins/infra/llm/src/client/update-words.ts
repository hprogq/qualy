import type { CapabilityState } from '../api.ts'
import * as m from '#messages'

// What somebody running an institution is told of an agreement that was
// updated: that it was, and from when it applies or what waits for them. What
// has changed is in the agreement itself, and is shown with it.

/** of the service as a whole */
export const serviceUpdate = ({ takesEffect }: CapabilityState): string =>
  takesEffect === null ? m.told_paused() : m.told_planned({ day: takesEffect })

/** of one ability */
export const abilityUpdate = ({ name, state, takesEffect }: CapabilityState): string =>
  takesEffect !== null
    ? m.told_abilityPlanned({ name, day: takesEffect })
    : state === 'paused'
      ? m.told_abilityMoved({ name })
      : m.told_abilityPartly({ name })
