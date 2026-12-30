import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { paper, rounds as at } from './rounds.stylex.ts'

// How the page is laid out at a desk, for the page and for its outline.

export const desk = stylex.create({
  desk: {
    display: 'grid',
    minHeight: 0,
    flexGrow: 1,
    gridTemplateColumns: 'minmax(0, 1fr)',
    gridTemplateRows: { default: 'minmax(0, 1fr)', [at.under]: 'none' },
    alignContent: { default: null, [at.under]: 'start' },
    // in a window too narrow for two columns, or lower than the round is tall, it is gone down
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  beside: {
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 440px',
      [at.close]: 'minmax(0, 1fr) 340px',
      [at.under]: 'minmax(0, 1fr)',
    },
  },
  // the corner is free from a width up, and below it they have a side as many of them do
  besideFew: {
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 400px',
      [at.close]: 'minmax(0, 1fr) 340px',
      [at.under]: 'minmax(0, 1fr)',
      [at.corner]: 'minmax(0, 1fr)',
    },
  },
  sheet: {
    position: 'relative',
    // its edge lies over what stands beside it
    zIndex: 1,
    display: 'flex',
    boxSizing: 'border-box',
    minWidth: 0,
    // whatever it holds is never cut off; with others under it, they are seen to be there
    minHeight: { default: 560, [at.under]: 'max(560px, 100cqh - 112px)' },
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: '15px 15px 0 0',
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${paper.edge}`,
  },
  none: { display: 'flex', flexGrow: 1, flexDirection: 'column' },
})
