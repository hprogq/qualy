import { type ReactNode, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Link } from '@qualy/table/ranks'
import { layersOf } from './layers.ts'

// What leads to what, from left to right: a box to each thing and a line to
// each link. Resting on one shows it with what it is linked with, and the rest
// steps back; pressing it opens it.

const styles = stylex.create({
  roll: { overflowX: 'auto', scrollbarWidth: 'thin', paddingBlock: 2 },
  field: { position: 'relative' },
  size: (width: number, height: number) => ({ width, height }),
  lines: { position: 'absolute', inset: 0, overflow: 'visible' },
  line: {
    fill: 'none',
    stroke: `color-mix(in oklab, ${tokens.foreground} 30%, ${tokens.surface})`,
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    transitionProperty: 'stroke',
    transitionDuration: '120ms',
  },
  // it may be, and nothing is
  bare: { strokeDasharray: '2 5' },
  lineLit: { stroke: `color-mix(in oklab, ${tokens.foreground} 78%, ${tokens.surface})` },
  lineDim: { stroke: `color-mix(in oklab, ${tokens.foreground} 9%, ${tokens.surface})` },
  box: {
    position: 'absolute',
    display: 'flex',
    boxSizing: 'border-box',
    flexDirection: 'column',
    justifyContent: 'center',
    paddingBlock: 0,
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 9,
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '19px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px rgba(0, 0, 0, 0.04)`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
    outline: 'none',
    cursor: 'pointer',
  },
  place: (x: number, y: number, width: number, height: number) => ({
    insetInlineStart: x,
    insetBlockStart: y,
    width,
    height,
  }),
  words: { transitionProperty: 'opacity', transitionDuration: '120ms' },
  dim: { opacity: 0.32 },
  name: {
    display: 'block',
    overflow: 'hidden',
    fontWeight: 600,
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  under: {
    display: 'block',
    overflow: 'hidden',
    fontSize: 12.5,
    lineHeight: '17px',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  still: { cursor: 'default', backgroundColor: tokens.surface },
})

export interface GraphNode {
  readonly id: string
  readonly name: string
  readonly under?: ReactNode
}

const TALL = 52

export function LinkGraph({
  label,
  nodes,
  links,
  bare,
  wide = 96,
  between = 30,
  gap = 18,
  onPick,
}: {
  label: string
  nodes: readonly GraphNode[]
  links: readonly Link[]
  /** the link is there and nothing uses it */
  bare?: (from: string, to: string) => boolean
  wide?: number
  between?: number
  gap?: number
  onPick: (id: string) => void
}) {
  const [over, setOver] = useState<string | null>(null)
  const drawn = useMemo(
    () => layersOf({ ids: nodes.map(({ id }) => id), links, wide, tall: TALL, between, gap }),
    [nodes, links, wide, between, gap],
  )
  const lit =
    over === null
      ? null
      : new Set([over, ...links.flatMap(([a, b]) => (a === over ? [b] : b === over ? [a] : []))])
  return (
    <div {...stylex.props(styles.roll)}>
      <div
        role="group"
        aria-label={label}
        onPointerLeave={() => setOver(null)}
        {...stylex.props(styles.field, styles.size(drawn.width, drawn.height))}
      >
        <svg aria-hidden width={drawn.width} height={drawn.height} {...stylex.props(styles.lines)}>
          {drawn.paths.map(({ from, to, d }) => (
            <path
              key={`${from} ${to}`}
              d={d}
              {...stylex.props(
                styles.line,
                bare?.(from, to) === true && styles.bare,
                over !== null && (from === over || to === over ? styles.lineLit : styles.lineDim),
              )}
            />
          ))}
        </svg>
        {nodes.map((node) => {
          const { x, y } = drawn.at.get(node.id)!
          const quiet = lit !== null && !lit.has(node.id)
          return (
            <button
              key={node.id}
              type="button"
              title={node.name}
              onPointerEnter={() => setOver(node.id)}
              onFocus={() => setOver(node.id)}
              onBlur={() => setOver(null)}
              onClick={() => onPick(node.id)}
              {...stylex.props(styles.box, styles.place(x, y, wide, TALL))}
            >
              <span {...stylex.props(styles.words, styles.name, quiet && styles.dim)}>
                {node.name}
              </span>
              {node.under !== undefined && (
                <span {...stylex.props(styles.words, styles.under, quiet && styles.dim)}>
                  {node.under}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** the same before anybody knows what leads to what: as many boxes one after the other */
export function LinkWaits({
  boxes = 7,
  wide = 96,
  between = 30,
}: {
  boxes?: number
  wide?: number
  between?: number
}) {
  const width = boxes * wide + (boxes - 1) * between
  return (
    <div aria-hidden {...stylex.props(styles.roll)}>
      <div {...stylex.props(styles.field, styles.size(width, TALL))}>
        <svg width={width} height={TALL} {...stylex.props(styles.lines)}>
          <path
            d={`M0 ${String(TALL / 2)}H${String(width)}`}
            {...stylex.props(styles.line, styles.lineDim)}
          />
        </svg>
        {Array.from({ length: boxes }, (_, at) => (
          <div
            key={at}
            {...stylex.props(
              styles.box,
              styles.still,
              styles.place(at * (wide + between), 0, wide, TALL),
              waveAt(at),
            )}
          >
            <Words w={[34, 48, 40][at % 3]!} xstyle={styles.name} />
            <Words w={[52, 44, 58][at % 3]!} h={8} xstyle={styles.under} />
          </div>
        ))}
      </div>
    </div>
  )
}
