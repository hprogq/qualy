import * as stylex from '@stylexjs/stylex'

/**
 * The table answers to its own width, not the window's: beside the batch's
 * rail a laptop leaves it far less room than the screen suggests, and seven
 * fixed columns there squeezed the names - the thing a reader is looking
 * for - down to a character or two.
 */
export const tableShape = stylex.defineConsts({
  stacked: '@container (max-width: 619.98px)',
  middling: '@container (min-width: 620px) and (max-width: 899.98px)',
  /** what every row lines up against, where there is room for all of it */
  columns: 'minmax(0, 1fr) 5.25rem 4.75rem 9rem 8rem 5.5rem 4.5rem',
  /** less room: the way a question is filed goes first, since it is rarely what differs */
  columnsMiddling: 'minmax(0, 1fr) 5.25rem 4.5rem 7.5rem 5rem 4.5rem',
})
