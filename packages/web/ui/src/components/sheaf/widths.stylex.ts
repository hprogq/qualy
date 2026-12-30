import * as stylex from '@stylexjs/stylex'

/** over every page, and under every window, menu and remark there is over one */
export const layers = stylex.defineConsts({ opening: '900', page: '901' })

// Where the front one of several sheets lies, named once: the page lays it there
// (sheets.tsx), and the page that comes after it begins with it there (opening.tsx).
// All of it is lengths of the room the sheets have, so whoever changes the window
// is followed by the stylesheet alone, and a picture of the page drawn small lies
// as the page does. How high that room is they are told (`--sheaf-tall`).
export const sheaf = stylex.defineConsts({
  /** in a hand the front sheet is as wide as the window */
  hand: '@container sheaf (max-width: 767.98px)',
  /** for a few keys */
  narrowSide: 'calc(50cqw - 280px)',
  narrowTop: 'max(76px, calc(var(--sheaf-tall) * 0.185))',
  /** for something to be read */
  wideSide: 'max(40px, calc(50cqw - 390px))',
  wideTop: 'clamp(72px, calc(var(--sheaf-tall) * 0.115), 140px)',
  /** its edges run along the window's own, just out of sight */
  handSide: '-1px',
  handTop:
    'calc(clamp(80px, calc(var(--sheaf-tall) * 0.132), 88px) + env(safe-area-inset-top, 0px))',
})
