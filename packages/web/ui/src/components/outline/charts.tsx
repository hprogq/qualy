'use client'

import * as stylex from '@stylexjs/stylex'

import { marks } from '../../theme/marks.stylex.ts'
import { Strip } from '../strip.tsx'
import { Bone, Wave } from './bone.tsx'

// Charts on their way, as the pieces they are drawn in.

const styles = stylex.create({
  strip: { display: 'flex', flexDirection: 'column' },
  legend: { display: 'flex', height: 28, alignItems: 'center', gap: 22 },
  over: { marginBlockEnd: 6 },
  one: { display: 'flex', alignItems: 'center', gap: 7 },
  ring: (size: number, thick: number) => ({
    flexShrink: 0,
    width: size,
    height: size,
    borderRadius: '50%',
    maskImage: `radial-gradient(circle closest-side, transparent calc(100% - ${String(thick)}px), #000 calc(100% - ${String(thick)}px + 1px))`,
  }),
  ringPieces: {
    backgroundImage: `repeating-conic-gradient(${marks.ahead} 0deg 7.2deg, transparent 7.2deg 9deg)`,
  },
  columns: { display: 'flex', alignItems: 'flex-end', gap: 3 },
  room: (height: number) => ({ height }),
  column: {
    flexGrow: 1,
    flexBasis: '0%',
    backgroundImage: `repeating-linear-gradient(to top, ${marks.ahead} 0px 7px, transparent 7px 9px)`,
  },
  tall: (height: string) => ({ height }),
})

/** the names of what a chart or a strip is made of, each after its mark */
export function OutlineLegend({ names }: { names: number }) {
  return (
    <div {...stylex.props(styles.legend)}>
      {Array.from({ length: names }, (_, at) => (
        <span key={at} {...stylex.props(styles.one)}>
          <Bone w={9} h={9} />
          <Bone w={[66, 84, 60, 72, 58][at % 5]!} h={11} />
        </span>
      ))}
    </div>
  )
}

/** a strip of pieces, and the names of what they are over it */
export function OutlineStrip({
  legend = 4,
  pieces = 72,
}: {
  /** as many names as stand over it */
  legend?: number
  pieces?: number
}) {
  return (
    <div {...stylex.props(styles.strip)}>
      {legend > 0 && (
        <div {...stylex.props(styles.over)}>
          <OutlineLegend names={legend} />
        </div>
      )}
      <Strip pieces={Array.from({ length: pieces }, () => ({ tone: 'ahead' as const }))} />
    </div>
  )
}

export function OutlineRing({ size, thick = 18 }: { size: number; thick?: number }) {
  return (
    <Wave at={0}>
      <div {...stylex.props(styles.ring(size, thick), styles.ringPieces)} />
    </Wave>
  )
}

/** columns of cells, as scores are laid out; higher in the middle, as they mostly are */
export function OutlineColumns({
  height,
  columns = 36,
  shape = 'heap',
}: {
  height: number
  columns?: number
  /** a heap of scores, or something that has been growing */
  shape?: 'heap' | 'growing'
}) {
  return (
    <Wave at={1}>
      <div {...stylex.props(styles.columns, styles.room(height))}>
        {Array.from({ length: columns }, (_, at) => {
          const along = at / (columns - 1)
          const share =
            shape === 'heap'
              ? 0.12 + 0.72 * Math.exp(-((along - 0.42) ** 2) / 0.045) + ((at * 7) % 5) * 0.03
              : Math.min(1, 0.06 + 1.5 * along) * (0.94 + ((at * 5) % 3) * 0.02)
          return (
            <span
              key={at}
              {...stylex.props(styles.column, styles.tall(`${(share * 100).toFixed(0)}%`))}
            />
          )
        })}
      </div>
    </Wave>
  )
}
