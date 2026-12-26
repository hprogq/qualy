import { memo } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StripDto } from './dto.ts'
import { tones } from './marks.stylex.ts'

// How some people's points lie, as one row of cells: darker where more of them
// are, taller between the quartiles, and in ink and tallest where the middle
// one of them is. Along a line of a quota, the ones who reach it are told in
// darker greys than those who do not.

const styles = stylex.create({
  strip: { display: 'flex', height: 22, alignItems: 'center', gap: 2.5 },
  cell: { minWidth: 1, height: 9, flexGrow: 1, flexBasis: 0, borderRadius: 1.5 },
  half: { height: 15 },
  middle: { height: 22, backgroundColor: tones.ink },
  none: { backgroundColor: tones.bare },
  few: { backgroundColor: tones.grey2 },
  some: { backgroundColor: tones.grey3 },
  most: { backgroundColor: tones.grey5 },
  fewUnder: { backgroundColor: tones.grey1 },
  someUnder: { backgroundColor: tones.grey2 },
  mostUnder: { backgroundColor: tones.grey3 },
  fewOver: { backgroundColor: tones.grey4 },
  someOver: { backgroundColor: tones.grey5 },
  mostOver: { backgroundColor: tones.grey6 },
})

const TONES = {
  plain: [styles.few, styles.some, styles.most],
  under: [styles.fewUnder, styles.someUnder, styles.mostUnder],
  over: [styles.fewOver, styles.someOver, styles.mostOver],
} as const

export const StripBits = memo(function StripBits({
  strip: { cells, lower, middle, upper },
  over = null,
}: {
  strip: StripDto
  /** the first cell of those who reach the line; null where the strip has none */
  over?: number | null
}) {
  // by the root of how many there are, or the few of a long tail would not be seen beside the many
  const most = Math.sqrt(Math.max(1, ...cells))
  return (
    <div aria-hidden {...stylex.props(styles.strip)}>
      {cells.map((many, at) => {
        const share = Math.sqrt(many) / most
        const tone = TONES[over === null ? 'plain' : at >= over ? 'over' : 'under']
        return (
          <span
            key={at}
            {...stylex.props(
              styles.cell,
              many === 0 ? styles.none : tone[share > 0.6 ? 2 : share > 0.3 ? 1 : 0],
              at >= lower && at <= upper && styles.half,
              at === middle && styles.middle,
            )}
          />
        )
      })}
    </div>
  )
})
