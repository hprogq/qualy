import * as stylex from '@stylexjs/stylex'
import { type LitPlace, turnedPlace } from './lit.ts'

// Places on a sheet that stand out, drawn over it: the sheet has to be a
// positioned element that is as large as it is seen.

const styles = stylex.create({
  // a little wider than what is written there
  place: (l: number, t: number, r: number, b: number) => ({
    position: 'absolute',
    insetInlineStart: `calc(${String(l / 10)}% - 4px)`,
    insetBlockStart: `calc(${String(t / 10)}% - 3px)`,
    width: `calc(${String((r - l) / 10)}% + 8px)`,
    height: `calc(${String((b - t) / 10)}% + 6px)`,
    borderRadius: 4,
    pointerEvents: 'none',
    borderWidth: 1.5,
    borderStyle: 'solid',
    transitionProperty: 'background-color, box-shadow',
    transitionDuration: '180ms',
  }),
  // on whatever colour the paper is
  odd: { borderColor: '#d9860b', backgroundColor: 'rgb(245 166 35 / 0.16)' },
  same: { borderColor: '#17946a', backgroundColor: 'rgb(23 148 106 / 0.13)' },
  unsaid: { borderColor: '#6f6d69', backgroundColor: 'rgb(111 109 105 / 0.13)' },
})

export function LitPlaces({
  places,
  turns = 0,
}: {
  places: readonly Pick<LitPlace, 'place' | 'tone'>[]
  /** how often the sheet was turned, a quarter at a time to the right */
  turns?: number
}) {
  return places.map(({ place, tone }) =>
    place === null ? null : (
      <span
        key={place.join(' ')}
        aria-hidden
        data-spot={tone}
        {...stylex.props(styles.place(...turnedPlace(place, turns)), styles[tone])}
      />
    ),
  )
}
