import { type KeyboardEvent, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'
import { aboveOf, type OrgNode, type OrgShape, withinOf } from '../shape.ts'
import { type Block, partitionOf, TALL } from './partition.ts'
import * as m from '#messages'

// The structure as one drawing (see `partition.ts`). Resting on a unit shows
// what it belongs to and what belongs to it; a press opens it, or, where there
// is more under it than is drawn, begins the drawing with it.

const ink = (share: number) =>
  `color-mix(in oklab, ${tokens.foreground} ${String(share)}%, ${tokens.surface})`

const styles = stylex.create({
  whole: {
    display: 'flex',
    boxSizing: 'border-box',
    minWidth: 760,
    minHeight: '100%',
    flexDirection: 'column',
    paddingBlockEnd: 20,
    paddingInline: 28,
  },
  heads: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    height: 44,
    flexShrink: 0,
    backgroundColor: tokens.surface,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  head: {
    position: 'absolute',
    insetBlockStart: 9,
    display: 'flex',
    gap: 2,
    fontSize: 13,
    lineHeight: '20px',
    whiteSpace: 'nowrap',
  },
  at: (left: string) => ({ insetInlineStart: left }),
  headKey: {
    height: 26,
    marginInlineStart: { default: 0, ':first-child': -7 },
    paddingBlock: 0,
    paddingInline: 7,
    borderWidth: 0,
    borderRadius: 7,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    fontWeight: 500,
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  headOn: {
    color: tokens.primaryForeground,
    backgroundColor: { default: tokens.primary, ':hover': tokens.primary },
  },
  headMany: {
    marginInlineStart: 5,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    opacity: 0.62,
  },
  field: { position: 'relative', flexGrow: 1, marginBlockStart: 10 },
  least: (height: number) => ({ minHeight: height }),
  block: {
    position: 'absolute',
    display: 'flex',
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
    paddingBlock: 0,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 4,
    fontFamily: 'inherit',
    fontSize: 12.5,
    lineHeight: '16px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: ink(7), ':hover': ink(16) },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
    cursor: 'pointer',
  },
  place: (left: string, width: string, top: string, height: string) => ({
    insetInlineStart: left,
    insetBlockStart: top,
    width: `calc(${width} - 3px)`,
    height: `calc(${height} - 2.5px)`,
  }),
  tall: { flexDirection: 'column', alignItems: 'stretch', gap: 1, paddingBlockStart: 7 },
  near: { backgroundColor: ink(13) },
  // the others step back while one kind of unit is looked for
  far: { color: tokens.mutedForeground, backgroundColor: { default: ink(3.5), ':hover': ink(9) } },
  empty: {
    backgroundColor: { default: 'transparent', ':hover': ink(9) },
    boxShadow: {
      default: `inset 0 0 0 1px ${ink(20)}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  nameTall: { fontWeight: 500, whiteSpace: 'normal' },
  figure: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
  },
  figureTall: { marginInlineStart: 0 },
  more: { width: 13, height: 13, flexShrink: 0, opacity: 0.6 },
  moreTall: { position: 'absolute', insetInlineEnd: 6, insetBlockStart: 9 },
  wire: { position: 'absolute', height: 1, backgroundColor: ink(16) },
  still: { cursor: 'default', backgroundColor: ink(5) },
  headStill: { display: 'flex', height: 26, alignItems: 'center' },
})

const share = (of: number) => `${String(Math.round(of * 1e6) / 1e4)}%`

/** as tall as it is drawn at the least, in pixels */
const LEAST = 620

export function StructureChart({
  shape,
  top,
  onOpen,
  onZoom,
}: {
  shape: OrgShape
  /** the unit it begins with */
  top: OrgNode
  onOpen: (id: string) => void
  onZoom: (id: string) => void
}) {
  const field = useRef<HTMLDivElement>(null)
  const arrival = useArrival()
  const [over, setOver] = useState<string | null>(null)
  const [kind, setKind] = useState<string | null>(null)
  const [stop, setStop] = useState<string | null>(null)
  const { blocks, columns, room } = useMemo(() => partitionOf(shape, top, LEAST), [shape, top])
  const columnOf = new Map(columns.map((column) => [column.level, column]))
  const drawn = new Map(blocks.map((block) => [block.node.id, block]))
  /** the unit rested on, what it belongs to and what belongs to it */
  const near = useMemo(
    () =>
      over === null
        ? null
        : new Set([...aboveOf(shape, over), ...withinOf(shape, over)].map(({ id }) => id)),
    [shape, over],
  )
  const figure = (node: OrgNode) =>
    shape.people === null ? null : m.figure({ count: shape.people.all(node.id) })
  const press = ({ node, more }: Block) =>
    more && node.id !== top.id ? onZoom(node.id) : onOpen(node.id)
  // one stop for the tab key: the arrows go to what it belongs to, what
  // belongs to it, and the ones beside it
  const go = (event: KeyboardEvent, { node }: Block) => {
    const beside = shape.childrenOf.get(node.parentId ?? '') ?? []
    const next =
      event.key === 'ArrowLeft'
        ? node.parentId
        : event.key === 'ArrowRight'
          ? shape.childrenOf.get(node.id)?.[0]?.id
          : event.key === 'ArrowUp' || event.key === 'ArrowDown'
            ? beside[beside.indexOf(node) + (event.key === 'ArrowUp' ? -1 : 1)]?.id
            : undefined
    if (next === undefined || next === null || !drawn.has(next)) return
    event.preventDefault()
    field.current?.querySelector<HTMLElement>(`[data-unit="${CSS.escape(next)}"]`)?.focus()
  }
  const seat = stop !== null && drawn.has(stop) ? stop : top.id
  return (
    <div data-testid="structure-chart" {...stylex.props(styles.whole, arrival)}>
      <div {...stylex.props(styles.heads)}>
        {columns.map((column) => (
          <span key={column.level} {...stylex.props(styles.head, styles.at(share(column.left)))}>
            {column.kinds.map(({ typeId, many }) => (
              <button
                key={typeId}
                type="button"
                aria-pressed={kind === typeId}
                title={m.chart_only({ name: shape.typeById.get(typeId)?.name ?? '' })}
                onClick={() => setKind(kind === typeId ? null : typeId)}
                {...stylex.props(styles.headKey, kind === typeId && styles.headOn)}
              >
                {shape.typeById.get(typeId)?.name}
                <span {...stylex.props(styles.headMany)}>{m.figure({ count: many })}</span>
              </button>
            ))}
          </span>
        ))}
      </div>
      <div
        ref={field}
        role="group"
        aria-label={m.chart_label()}
        onPointerLeave={() => setOver(null)}
        {...stylex.props(styles.field, styles.least(room))}
      >
        {blocks.map((block) => {
          const { node, level, from, tall, wireFrom } = block
          const column = columnOf.get(level)!
          const isTall = tall * room > TALL
          const wire = wireFrom === null ? undefined : columnOf.get(wireFrom)
          const said = figure(node)
          return [
            wire !== undefined && (
              <span
                key={`${node.id} wire`}
                aria-hidden
                {...stylex.props(
                  styles.wire,
                  styles.place(
                    share(wire.left),
                    share(column.left - wire.left),
                    `calc(${share(from)} + ${String(Math.min(tall * room, 24) / 2)}px)`,
                    '3.5px',
                  ),
                )}
              />
            ),
            <button
              key={node.id}
              type="button"
              data-unit={node.id}
              data-more={block.more || undefined}
              title={m.chart_unit({
                name: node.name,
                type: shape.typeById.get(node.orgTypeId)?.name ?? '',
              })}
              tabIndex={node.id === seat ? 0 : -1}
              onFocus={() => setStop(node.id)}
              onKeyDown={(event) => go(event, block)}
              onPointerEnter={() => setOver(node.id)}
              onClick={() => press(block)}
              {...stylex.props(
                styles.block,
                styles.place(share(column.left), share(column.width), share(from), share(tall)),
                isTall && styles.tall,
                shape.people !== null && shape.people.all(node.id) === 0 && styles.empty,
                near?.has(node.id) === true && node.id !== over && styles.near,
                kind !== null && node.orgTypeId !== kind && styles.far,
              )}
            >
              <span {...stylex.props(styles.name, isTall && styles.nameTall)}>{node.name}</span>
              {said !== null && (
                <span {...stylex.props(styles.figure, isTall && styles.figureTall)}>{said}</span>
              )}
              {block.more && (
                <ChevronRightIcon
                  aria-hidden
                  {...stylex.props(styles.more, isTall && styles.moreTall)}
                />
              )}
            </button>,
          ]
        })}
      </div>
    </div>
  )
}

/** how many units stand in each column of a drawing nobody has the units of yet */
const COLUMNS = [1, 2, 3, 5, 11]

/** the same drawing before the units are here */
export function ChartWaits() {
  return (
    <div aria-hidden {...stylex.props(styles.whole)}>
      <div {...stylex.props(styles.heads)}>
        {COLUMNS.map((_, at) => (
          <span key={at} {...stylex.props(styles.head, styles.at(share(at / COLUMNS.length)))}>
            <span {...stylex.props(styles.headStill, waveAt(at))}>
              <Words w={[30, 42, 34][at % 3]!} />
            </span>
          </span>
        ))}
      </div>
      <div {...stylex.props(styles.field, styles.least(LEAST))}>
        {COLUMNS.flatMap((many, column) =>
          Array.from({ length: many }, (_, at) => (
            <span
              key={`${String(column)} ${String(at)}`}
              {...stylex.props(
                styles.block,
                styles.still,
                styles.place(
                  share(column / COLUMNS.length),
                  share(1 / COLUMNS.length),
                  share(at / many),
                  share(1 / many),
                ),
                many < 5 && styles.tall,
                waveAt(column + at),
              )}
            >
              <Words w={[58, 74, 46, 66][(column + at) % 4]!} />
            </span>
          )),
        )}
      </div>
    </div>
  )
}
