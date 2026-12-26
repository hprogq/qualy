import { useIsBelow } from '@qualy/ui/use-mobile'

/**
 * How many pieces the strip over the round is drawn in, and the least room
 * they have.
 *
 * By the width of the window, in steps, and never by measuring the strip. A
 * server can only guess what a strip is going to measure, and the page then
 * drew it again in as many pieces as there was room for: everybody saw it
 * jump as the page came alive. The window it does know, so both draw the
 * same. Within a step the pieces are a little wider or narrower, and the
 * words over them are set for the narrowest it gets: the rail unfolded.
 */
const STEPS = [
  { below: 480, count: 40, least: 288 },
  { below: 640, count: 56, least: 440 },
  { below: 768, count: 72, least: 600 },
  { below: 900, count: 60, least: 484 },
  { below: 1024, count: 74, least: 616 },
  { below: 1200, count: 84, least: 676 },
  { below: 1440, count: 96, least: 825 },
  { below: 1680, count: 112, least: 932 },
  { below: 2000, count: 140, least: 1172 },
] as const
const WIDEST = { count: 176, least: 1490 } as const

export const usePieces = (): { readonly count: number; readonly least: number } => {
  // the steps are as many as they are, on every drawing
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const below = STEPS.map((step) => useIsBelow(step.below))
  return STEPS[below.indexOf(true)] ?? WIDEST
}
