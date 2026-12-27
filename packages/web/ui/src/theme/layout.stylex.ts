import * as stylex from '@stylexjs/stylex'

// The page's own margin on a narrow screen, named once.
//
// It grows a little with the screen rather than sitting at one number: a
// gutter drawn for a 390pt phone reads as the card being pressed against
// the glass on a 430pt one, where the same 16 is a smaller share of the
// width. A clamp rather than a breakpoint, because nothing about this
// changes at a threshold - it is one relationship held between a floor
// (320pt phones have no width to give away) and a ceiling (past 20 the
// page starts eating the line, and a long Chinese title wraps sooner).
//
// Anything that bleeds to the screen's edge and back - a track that
// scrolls sideways, a row of pills - takes this same value as its
// negative margin and its padding. Written out by hand the two drifted
// apart the moment the gutter moved, and the cards in the track sat four
// pixels off the column they are meant to line up with.
export const layout = stylex.defineConsts({
  pageGutter: 'clamp(16px, 4.5vw, 20px)',
  // The first row of the window, whoever draws it: the shell's bar, the bar
  // of a workbench standing in its place, and the head of a panel beside
  // either. Their rules run on into one another, so they are one height.
  topBarHeight: '56px',
  // As much of the window as can be seen: all of it, or what the keyboard of a
  // phone or a tablet leaves (hooks/use-keyboard-room.ts). For whatever is measured
  // by the window rather than by what it stands in.
  seenHeight: 'calc(100dvh - var(--q-seen-top, 0px) - var(--q-seen-bottom, 0px))',
})
