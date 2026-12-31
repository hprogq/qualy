import * as stylex from '@stylexjs/stylex'

// Where the page a question's basis is set on changes shape: its own room says
// so, whatever lies beside it. The page is another plugin's, which names it.
export const basisPage = stylex.defineConsts({
  /** the document has little room beside the notes, or stands there by itself */
  close: '@container setup (max-width: 1299.98px)',
})
