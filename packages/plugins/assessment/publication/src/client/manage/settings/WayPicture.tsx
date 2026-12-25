import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { FULL, pieceOf } from '../../paper/rings.ts'

// A way of publishing, drawn small as the page it makes: a ring of points or
// of places, the rows beside it, and under them the others where they are
// listed.

const styles = stylex.create({
  picture: {
    display: 'block',
    width: '100%',
    borderRadius: 6,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.divider}`,
  },
  ink: (share: number) => ({
    fill: `color-mix(in oklab, ${tokens.foreground} ${String(share)}%, transparent)`,
  }),
})

interface Box {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly ink: number
  readonly r?: number
}

const drawn = (list: boolean, ranks: boolean) => {
  const middle = list ? 19 : 33
  const boxes: Box[] = []
  const many = ranks ? 13 : 18
  const pieces = Array.from({ length: many }, (_, at) => {
    const own = ranks && at === 2
    const [from, to] = own ? [at, at + 1] : [at + 0.14, at + 0.86]
    return {
      path: pieceOf(0, 7.5, 12.5, (from * FULL) / many, (to * FULL) / many, own ? 1.8 : 0),
      ink: ranks ? (own ? 100 : 25) : at < 13 ? 100 : 15,
    }
  })
  for (const [row, share] of [0.62, 0.78, 0.4].entries()) {
    const y = middle - 10 + row * 8.2
    if (ranks) {
      boxes.push({ x: 44, y: y + 0.8, w: 86, h: 2.6, ink: 15 })
      boxes.push({ x: 44 + 86 * share, y: y - 1.2, w: 2.4, h: 6.6, ink: 100, r: 0.8 })
    } else {
      boxes.push({ x: 44, y: y + 0.4, w: 86, h: 3.4, ink: 11 })
      boxes.push({ x: 44, y: y + 0.4, w: 86 * share, h: 3.4, ink: row === 0 ? 100 : 48 })
    }
  }
  if (list)
    for (const row of [0, 1, 2]) {
      const y = 40 + row * 8
      const own = row === 1
      if (own) boxes.push({ x: 6, y: y - 2.6, w: 126, h: 8.2, ink: 7, r: 2 })
      if (ranks) boxes.push({ x: 10, y, w: 3.4, h: 3.2, ink: own ? 100 : 38, r: 0.8 })
      boxes.push({
        x: ranks ? 18 : 10,
        y,
        w: own ? 20 : 16 + row * 3,
        h: 3.2,
        ink: own ? 100 : 48,
      })
      for (const x of [58, 82]) boxes.push({ x, y, w: 12, h: 3.2, ink: 18 })
      boxes.push({ x: 114, y, w: 14, h: 3.2, ink: own ? 100 : 48 })
    }
  return { middle, pieces, boxes }
}

export function WayPicture({
  list,
  ranks,
  xstyle,
}: {
  list: boolean
  ranks: boolean
  xstyle?: stylex.StyleXStyles
}) {
  const { middle, pieces, boxes } = drawn(list, ranks)
  return (
    <svg aria-hidden viewBox="0 0 138 66" {...stylex.props(styles.picture, xstyle)}>
      {boxes.map(({ x, y, w, h, ink, r = 1 }, at) => (
        <rect key={at} x={x} y={y} width={w} height={h} rx={r} {...stylex.props(styles.ink(ink))} />
      ))}
      <g transform={`translate(22 ${String(middle)})`}>
        {pieces.map(({ path, ink }, at) => (
          <path key={at} d={path} {...stylex.props(styles.ink(ink))} />
        ))}
      </g>
    </svg>
  )
}
