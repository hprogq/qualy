import * as stylex from '@stylexjs/stylex'

// The light a pointer is over the lines on a ground (hooks/use-light.ts): the
// same lines once more, drawn as strong as they get and seen only as far as the
// light reaches. It falls off as light does, and not at an edge.
export const light = stylex.defineConsts({
  /** the strongest a line gets, where the pointer is */
  lit: 'color-mix(in srgb, var(--q-foreground) 44%, transparent)',
  /** what is seen of the lit lines */
  falls:
    'radial-gradient(circle 250px at var(--light-x, 0px) var(--light-y, 0px), #000, rgb(0 0 0 / 0.69) 17%, rgb(0 0 0 / 0.44) 33%, rgb(0 0 0 / 0.25) 50%, rgb(0 0 0 / 0.11) 67%, rgb(0 0 0 / 0.03) 83%, transparent)',
  near: 'var(--light-near, 0)',
})
