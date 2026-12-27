import * as m from '#messages'

/** whether somebody is still among those of a round */
export const membershipWords = (status: 'active' | 'excluded'): string =>
  status === 'excluded' ? m.person_membershipExcluded() : m.person_membershipActive()
