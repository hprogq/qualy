import * as stylex from '@stylexjs/stylex'

/**
 * How the table of the paper folds, by the room it is given: the rail, the
 * contents and the assistant beside it take from the window whatever they
 * take. What is said of a question on its own page goes first.
 */
export const paperTable = stylex.defineConsts({
  name: 'paper-table',
  // the two never hold at once: which of two such rules wins is nobody's to say
  middling: '@container paper-table (min-width: 840px) and (max-width: 1059.98px)',
  narrow: '@container paper-table (max-width: 839.98px)',
  columns:
    'minmax(230px, 1.5fr) minmax(150px, 1fr) 62px 62px minmax(92px, 104px) minmax(120px, 150px) 72px',
  columnsMiddling: 'minmax(200px, 1.4fr) minmax(130px, 1fr) 60px 60px 88px 132px',
  columnsNarrow: 'minmax(170px, 1.3fr) minmax(104px, 1fr) 58px 58px 132px',
  /** the one whose lines can be taken together */
  unused: '20px minmax(180px, 1.3fr) minmax(120px, 1fr) minmax(130px, 1fr) 104px 160px',
  unusedNarrow: '20px minmax(160px, 1.3fr) minmax(110px, 1fr) minmax(110px, 1fr)',
  stopped: 'minmax(180px, 1fr) minmax(180px, 1.3fr) 90px 130px 92px',
  stoppedNarrow: 'minmax(160px, 1fr) minmax(160px, 1.3fr) 92px',
})
