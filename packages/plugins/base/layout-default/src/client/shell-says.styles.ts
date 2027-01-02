import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { shell } from './shell.stylex.ts'

// What the open screen asks of the shell around it, said once at its root.
//
// A screen says in its html that it fills the room, stands something in the
// rail's place, takes the window or the foot of it (`ScreenFill` and its like),
// so that the first frame a server draws is right. Only the root asks for that,
// of itself, with `:has()`; every part of the shell reads the answer from these.
//
// No part asks the root about what is in it, as StyleX's `when` would have it. A
// browser keeps one account of what all rules with `:has()` in them may change,
// and one such rule says: anything at all, under anything that is asked. Each
// icon, each list and each button that came or went then had the styles of every
// element in the window computed again - a seventieth of a second on a desk, and
// several times that in a hand - and a press on a link did it three times over.
// `tools/tests/has-rules.test.ts` keeps it from coming back.

const FILLS = ':has([data-screen-fill])'
const ASIDE = ':has([data-screen-aside])'
const SHEETS = ':has([data-screen-sheets])'
const COVERS = ':has([data-screen-cover])'
const COVERS_PHONE = ':has([data-screen-cover-phone])'
const UNDER = ':has([data-screen-under])'
const HAS_FOOT = ':has([data-screen-foot])'
const CONTENTS = ':has([data-slot="folio-contents"])'
const ASSISTED = ':has([data-assistant-key])'

const FOOT_ROOM = `calc(${shell.bottomBarHeight} + env(safe-area-inset-bottom))`

const says = stylex.create({
  both: {
    // a screen that fills the room scrolls inside itself, and nothing around it does
    '--q-shell-scroll': { default: 'auto', [FILLS]: 'hidden' },
    // a page with contents beside it begins with them, set back from its sheet
    '--q-shell-page-ground': {
      default: tokens.surface,
      [CONTENTS]: { default: tokens.surface, [breakpoints.desktop]: tokens.surfaceInset },
    },
    // the bars at the foot of a phone: a tool may take the whole of its window,
    // and a screen the foot for a bar of its own
    '--q-shell-phone-bar': { default: 'block', [COVERS_PHONE]: 'none' },
    '--q-shell-own-foot': { default: 'block', [HAS_FOOT]: 'none' },
    // for what is only there where the reader has an assistant, in any page
    '--q-assisted': { default: 'none', [ASSISTED]: 'flex' },
  },
  frame: {
    '--q-shell-gutter': { default: 'stable', [FILLS]: 'auto' },
    // around a screen that fills the room, exactly the room the bars leave
    '--q-shell-page-min': { default: 'auto', [FILLS]: 0 },
    '--q-shell-page-shrink': { default: 0, [FILLS]: 1 },
    '--q-shell-foot': { default: 'contents', [FILLS]: 'none' },
    '--q-shell-phone-head': {
      default: shell.phoneTopBarHeight,
      [UNDER]: 'env(safe-area-inset-top)',
      [COVERS_PHONE]: '0px',
    },
    '--q-shell-phone-bars': { default: 'block', [UNDER]: 'none', [COVERS_PHONE]: 'none' },
    '--q-shell-phone-sections': { default: 'flex', [COVERS_PHONE]: 'none' },
    '--q-shell-phone-foot': { default: FOOT_ROOM, [COVERS_PHONE]: '0px' },
    // a screen that stands something of its own beside its work draws that column
    // itself, in this one's place, and has its own edges
    '--q-shell-side': { default: 'block', [ASIDE]: 'none' },
    '--q-shell-paper-end': { default: '16px', [ASIDE]: '0px' },
    '--q-shell-paper-edge': { default: '1px 1px 0', [ASIDE]: '0' },
    '--q-shell-paper-round': { default: '16px 16px 0 0', [ASIDE]: '0' },
    '--q-shell-paper': { default: tokens.surface, [ASIDE]: 'transparent' },
  },
  workspace: {
    // beside a column of its own a screen runs to the window's edge: only the
    // gutter goes, and a long account beside it still scrolls
    '--q-shell-gutter': { default: 'stable', [FILLS]: 'auto', [ASIDE]: 'auto' },
    // in a hand there is no such column
    '--q-shell-phone-gutter': { default: 'stable', [FILLS]: 'auto' },
    '--q-shell-phone-foot': { default: FOOT_ROOM, [HAS_FOOT]: '0px' },
    '--q-shell-top': { default: 'block', [COVERS]: 'none' },
    '--q-shell-rail': { default: 'flex', [ASIDE]: 'none', [COVERS]: 'none' },
    // a page under another has the way back and its own name there in a hand
    '--q-shell-phone-rail': { default: 'grid', [UNDER]: 'none', [COVERS]: 'none' },
    '--q-shell-paper-end': { default: '16px', [ASIDE]: '0px', [SHEETS]: '0px', [COVERS]: '0px' },
    '--q-shell-paper-edge': { default: '1px 1px 0', [ASIDE]: '0', [SHEETS]: '0', [COVERS]: '0' },
    '--q-shell-paper-round': {
      default: '16px 16px 0 0',
      [ASIDE]: '0',
      [SHEETS]: '0',
      [COVERS]: '0',
    },
    '--q-shell-paper': {
      default: tokens.surface,
      [ASIDE]: 'transparent',
      [SHEETS]: 'transparent',
      [COVERS]: 'transparent',
    },
  },
})

export const frameSays = [says.both, says.frame] as const
export const workspaceSays = [says.both, says.workspace] as const
