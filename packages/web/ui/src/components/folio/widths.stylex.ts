import * as stylex from '@stylexjs/stylex'

// Where a folio changes shape, named once.
//
// The contents stand beside the page only while there is room for both. The
// room is the folio's own rather than the window's: the shell's rail beside
// it is folded or not at the reader's wish, and a window of one width leaves
// two very different rooms. A phone is a different shape altogether - the
// page flows in the window and the contents are chosen from below - and that
// one is the window's to say, as it is for the shell.
//
// The two are never written one inside the other: a rule under a container's
// condition always wins over one under the window's, and what a phone needs
// otherwise is handed down in a custom property (folio.tsx).
export const folio = stylex.defineConsts({
  /** too narrow for the contents to stand beside the page */
  narrow: '@container folio (max-width: 899.98px)',
  /** room for the contents and a page wide enough for a table */
  wide: '@container folio (min-width: 900px)',
})
