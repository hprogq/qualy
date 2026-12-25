import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

/** a claim's state as a dot: full where it is decided or waits, a ring where it is still open */
export const dots = stylex.create({
  todo: { backgroundColor: marks.due },
  draft: { borderColor: marks.past, borderStyle: 'dashed' },
  review: {
    borderColor: tokens.foreground,
    backgroundImage: `linear-gradient(90deg, ${tokens.foreground} 50%, transparent 50%)`,
  },
  refused: { borderColor: marks.past },
  settled: { backgroundColor: marks.settled },
})
