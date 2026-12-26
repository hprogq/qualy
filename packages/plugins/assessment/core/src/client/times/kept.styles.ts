import * as stylex from '@stylexjs/stylex'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'

/** what shows one of two drawings of a timetable, whichever its reader last chose */
export const kept = stylex.create({
  stage: {
    display: {
      default: 'block',
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]: 'none',
    },
  },
  act: {
    display: {
      default: 'none',
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]: 'block',
    },
  },
})
