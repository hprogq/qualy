import * as stylex from '@stylexjs/stylex'

// How a name is set off as the chosen one among its like, without becoming any
// wider. The face has no axis of weight here, and a heavier cut of it has wider
// letters: the name grew as it was chosen, and what stands beside it moved.
//
// The stroke lies under the fill and adds ink around the same letters. Its
// colour is what fades: a width does not do so in every engine. A name keeps
// the weight it has, and wears as much ink as makes it read as one cut heavier:
// `word` for one of medium weight, `plain` for one of regular.
export const chosenInk = stylex.create({
  word: {
    paintOrder: 'stroke fill',
    WebkitTextStrokeWidth: '0.015em',
    WebkitTextStrokeColor: 'transparent',
    transitionProperty: '-webkit-text-stroke-color',
    transitionDuration: { default: '150ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'ease-out',
  },
  plain: { WebkitTextStrokeWidth: '0.03em' },
  chosen: { WebkitTextStrokeColor: 'currentColor' },
})
