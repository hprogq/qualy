import * as stylex from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'

// Words a model wrote.
//
// A page that shows them beside the product's own words and a person's
// says which are which without raising its voice: they keep the weight and
// the darkness of text that is meant to be read, and wear an ink whose hue
// drifts along the line. A screen applies this to the element that holds
// such words, and gives what stands before them - a mark, a name - the
// ink's first colour, because a drawn mark has no letters to clip to.

export const generated = stylex.create({
  // The ink is the element's ground, clipped to its letters. Where a
  // ground is not drawn at all - forced colours - the letters take the
  // system's own text colour instead of vanishing with it.
  ink: {
    backgroundImage: `linear-gradient(100deg, ${tokens.generatedFrom}, ${tokens.generatedVia} 48%, ${tokens.generatedTo})`,
    backgroundClip: 'text',
    WebkitBackgroundClip: 'text',
    color: { default: 'transparent', '@media (forced-colors: active)': 'CanvasText' },
  },
  // what stands before such words: a mark, drawn in the colour the ink begins with
  mark: { color: tokens.generatedFrom },
  // a rule beside them, in the ink's middle colour let down
  rule: { borderColor: `color-mix(in oklab, ${tokens.generatedVia} 40%, transparent)` },
})
