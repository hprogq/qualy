import * as m from '#messages'

/** how somebody's account stands, in a word */
export type PersonState = 'active' | 'never' | 'shut' | 'disabled'

export const stateWords = (state: PersonState): string => {
  switch (state) {
    case 'active':
      return m.state_active()
    case 'never':
      return m.state_never()
    case 'shut':
      return m.state_shut()
    case 'disabled':
      return m.state_disabled()
  }
}
