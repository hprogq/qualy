import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { points } from '@qualy/plugin-assessment/client/round'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationDetail, PublicationResults, PublicationUnit } from '../api.ts'
import { BOX } from '../paper/rings.ts'
import { levelName } from './words.ts'
import { UnitMenu } from './UnitMenu.tsx'
import { unitRing } from './unit-ring.ts'
import * as m from '#messages'

// How a round came out, or one unit of it: how many people, and for the total
// and every group the average, the middle, and how the results lie between the
// lowest and the highest anybody has.

const styles = stylex.create({
  band: {
    display: 'flex',
    alignItems: 'center',
    gap: 44,
    paddingBlock: '16px 14px',
    paddingInline: 36,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  bandPhone: { display: 'block', paddingBlock: '14px 12px', paddingInline: 16 },
  ring: { display: 'block', flexShrink: 0, width: 188, height: 188, marginInline: -6 },
  ringPhone: { width: 176, height: 176, marginInline: 'auto', marginBlock: '10px 4px' },
  piece: {
    cursor: 'pointer',
    fill: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
  },
  aside: { fill: `color-mix(in oklab, ${tokens.foreground} 15%, transparent)` },
  near: { fill: tokens.mutedForeground },
  chosen: { fill: tokens.foreground },
  whole: { fill: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)` },
  text: {
    fontVariantNumeric: 'tabular-nums',
    textAnchor: 'middle',
    fill: tokens.mutedForeground,
  },
  figure: { fontWeight: 600, letterSpacing: -1.2, fill: tokens.foreground },
  words: { minWidth: 0, flexGrow: 1 },
  line: {
    display: 'flex',
    minHeight: 30,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
  },
  about: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 14,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  seen: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    marginInlineStart: 12,
    paddingInlineStart: 22,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    fontSize: 13,
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
  },
  seenName: { color: tokens.mutedForeground },
  seenNext: { marginInlineStart: 12 },
  strong: { fontWeight: 600 },
  due: { color: tokens.warningForeground },
  keys: {
    display: 'flex',
    marginInlineStart: 'auto',
    alignItems: 'center',
    gap: 6,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  keyMiddle: { width: 4, height: 15, borderRadius: 1, backgroundColor: tokens.foreground },
  keyHalf: {
    width: 9,
    height: 12,
    marginInlineStart: 10,
    borderRadius: 1,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 36%, transparent)`,
  },
  table: { width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' },
  head: {
    height: 24,
    padding: 0,
    paddingInlineStart: 18,
    fontSize: 12.5,
    lineHeight: '20px',
    fontWeight: 400,
    textAlign: 'end',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  cell: { height: 33, padding: 0, paddingInlineStart: 18, textAlign: 'end', whiteSpace: 'nowrap' },
  nameCell: {
    maxWidth: 160,
    paddingInlineStart: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontWeight: 400,
    textAlign: 'start',
  },
  strip: { width: '100%', maxWidth: 0, textAlign: 'start' },
  drawn: { minWidth: 96 },
  quiet: { color: tokens.surfaceMutedForeground },
  stale: { opacity: 0.55 },
  bins: { display: 'flex', height: 26, alignItems: 'center', gap: 1 },
  bin: {
    height: 11,
    flexGrow: 1,
    flexBasis: '0%',
    borderRadius: 1,
    transitionProperty: 'height, background-color',
    transitionDuration: '200ms',
  },
  half: { height: 19 },
  middle: { height: 26, backgroundColor: tokens.foreground },
  ink: (share: number) => ({
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} ${String(share)}%, transparent)`,
  }),
  more: {
    marginBlockStart: 2,
    padding: 0,
    font: 'inherit',
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: tokens.border,
    textUnderlineOffset: 4,
    backgroundColor: 'transparent',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  morePhone: { minHeight: 44 },
  row: { paddingBlock: '5px 6px' },
  rowLine: { display: 'flex', alignItems: 'baseline', gap: 8 },
  rowName: { minWidth: 0, overflowWrap: 'anywhere' },
  rowMean: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  rowMeanSays: { fontSize: 15, fontWeight: 600, color: tokens.foreground },
  rowEnd: {
    minWidth: 92,
    flexShrink: 0,
    fontSize: 13,
    textAlign: 'end',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

type Lie = PublicationResults['rows'][number]

const FIRST = 5
const MIDDLE = BOX / 2

/** the results of a unit over the range of everybody, its middle half taller than the ends */
function Lie({ lie }: { lie: Lie }) {
  const { bins, at, beside } = lie
  const most = Math.max(...bins, 1)
  // a unit by itself stands darker over the faint outline of everybody else
  const [least, more] = beside === null ? [14, 36] : [28, 40]
  return (
    <div aria-hidden {...stylex.props(styles.bins)}>
      {bins.map((many, piece) => (
        <span
          key={piece}
          {...stylex.props(
            styles.bin,
            piece >= at.lower && piece <= at.upper && styles.half,
            piece === at.median
              ? styles.middle
              : styles.ink(
                  many > 0
                    ? Math.round(least + more * Math.sqrt(many / most))
                    : beside?.[piece] === true
                      ? 13
                      : 7,
                ),
          )}
        />
      ))}
    </div>
  )
}

/** the name of a unit fits between the two sides of the ring, or is cut */
const shortened = (name: string): string => {
  let wide = 0
  const fits = [...name].findIndex((letter) => {
    wide += letter.charCodeAt(0) > 0x2e80 ? 1 : 0.55
    return wide > 9.5
  })
  return fits === -1 ? name : `${[...name].slice(0, fits - 1).join('')}…`
}

function UnitRing({
  units,
  ring,
  people,
  results,
  chosen,
  publication,
  onChoose,
  compact,
}: {
  units: readonly PublicationUnit[]
  ring: string | null
  people: number
  results: PublicationResults
  chosen: string
  publication: PublicationDetail
  onChoose: (unit: string) => void
  compact: boolean
}) {
  const [near, setNear] = useState<string | null>(null)
  const pieces = useMemo(() => unitRing(units, ring, chosen), [units, ring, chosen])
  const over = pieces.find(({ unit }) => unit.id === near)?.unit
  const kind = ring === null ? '' : levelName(publication.levels, ring)
  const [above, figure, under] =
    over !== undefined
      ? [over.name, over.people, m.own_meanShort({ mean: points(over.mean) })]
      : results.unit !== null
        ? [results.unit.kind ?? m.people_unit(), results.people, m.ring_of({ of: people })]
        : [
            m.ring_people(),
            people,
            pieces.length === 0 ? '' : m.units_ofKind({ count: pieces.length, kind }),
          ]
  const short = shortened(above)
  return (
    <svg
      role="img"
      aria-label={
        pieces.length === 0
          ? m.units_people({ count: people })
          : m.ring_units({ count: pieces.length, kind, people })
      }
      viewBox={`0 0 ${String(BOX)} ${String(BOX)}`}
      onMouseLeave={() => setNear(null)}
      {...stylex.props(styles.ring, compact && styles.ringPhone)}
    >
      {pieces.length === 0 ? (
        <circle
          cx={MIDDLE}
          cy={MIDDLE}
          r={95}
          fill="none"
          strokeWidth={30}
          stroke="currentColor"
          opacity={0.25}
        />
      ) : (
        pieces.map(({ unit, path, chosen: on }) => (
          <path
            key={unit.id}
            d={path}
            data-unit={unit.id}
            onMouseEnter={() => setNear(unit.id)}
            onClick={() => onChoose(unit.id === chosen ? '' : unit.id)}
            {...stylex.props(
              styles.piece,
              chosen !== '' && styles.aside,
              unit.id === near && styles.near,
              on && styles.chosen,
            )}
          />
        ))
      )}
      <text x={MIDDLE} y={98} fontSize={16} {...stylex.props(styles.text)}>
        {short}
      </text>
      <text
        x={MIDDLE}
        y={139}
        fontSize={figure > 99_999 ? 36 : 44}
        {...stylex.props(styles.text, styles.figure)}
      >
        {m.figure_people({ count: figure })}
      </text>
      <text x={MIDDLE} y={164} fontSize={16} {...stylex.props(styles.text)}>
        {under}
      </text>
    </svg>
  )
}

export function ResultsBand({
  publication,
  units,
  allUnits,
  ring,
  results,
  chosen,
  stale,
  onChoose,
  compact,
}: {
  publication: PublicationDetail
  units: readonly PublicationUnit[]
  allUnits: boolean
  ring: string | null
  results: PublicationResults
  chosen: string
  stale: boolean
  onChoose: (unit: string) => void
  compact: boolean
}) {
  const [whole, setWhole] = useState(false)
  const { unit, people, holds, seen } = results
  const name = unit?.name ?? m.level_all()
  const rows =
    whole || results.rows.length <= FIRST + 1 ? results.rows : results.rows.slice(0, FIRST)
  const rest = results.rows.length > FIRST + 1 && (
    <button
      type="button"
      aria-expanded={whole}
      onClick={() => setWhole(!whole)}
      {...stylex.props(styles.more, compact && styles.morePhone)}
    >
      {whole ? m.own_fold() : m.own_rest({ count: results.rows.length - FIRST })}
    </button>
  )
  const menu = (
    <UnitMenu
      publicationId={publication.id}
      units={units}
      all={allUnits}
      people={compact ? people : publication.people}
      unseen={publication.seen === null ? null : publication.people - publication.seen}
      chosen={chosen}
      name={name}
      onChoose={onChoose}
      wide={compact}
    />
  )
  const picture = (
    <UnitRing
      units={units}
      ring={ring}
      people={publication.people}
      results={results}
      chosen={chosen}
      publication={publication}
      onChoose={onChoose}
      compact={compact}
    />
  )
  const nameOf = (row: Lie) => (row.id === null ? m.results_total() : row.name)
  if (compact)
    return (
      <section
        aria-label={m.results_about()}
        aria-busy={stale}
        {...stylex.props(styles.band, styles.bandPhone)}
      >
        {menu}
        {picture}
        <div role="list" {...stylex.props(stale && styles.stale)}>
          {rows.map((row) => (
            <div role="listitem" key={row.id ?? 'total'} {...stylex.props(styles.row)}>
              <div {...stylex.props(styles.rowLine)}>
                <span {...stylex.props(styles.rowName, row.id === null && styles.strong)}>
                  {nameOf(row)}
                </span>
                <span {...stylex.props(styles.rowMean)}>
                  {m.figures_meanShort()}{' '}
                  <span {...stylex.props(styles.rowMeanSays)}>{points(row.mean)}</span>
                </span>
                <span {...stylex.props(styles.rowEnd)}>
                  {m.figures_medianShort({ median: points(row.median) })}
                </span>
              </div>
              <Lie lie={row} />
            </div>
          ))}
        </div>
        {rest}
      </section>
    )
  return (
    <section aria-label={m.results_about()} {...stylex.props(styles.band)}>
      {picture}
      <div {...stylex.props(styles.words)}>
        <div {...stylex.props(styles.line)}>
          {menu}
          <span {...stylex.props(styles.about)}>
            {[
              ...(unit?.kind == null ? [] : [unit.kind]),
              m.units_people({ count: people }),
              ...holds
                .slice(0, 3)
                .map((held) => m.units_ofKind({ count: held.units, kind: held.kind })),
            ].map((says) => (
              <span key={says}>{says}</span>
            ))}
          </span>
          {seen !== null && (
            <span data-testid="results-seen" {...stylex.props(styles.seen)}>
              <span {...stylex.props(styles.seenName)}>{m.seen_yes()}</span>
              <span {...stylex.props(styles.strong)}>{m.figure_people({ count: seen })}</span>
              <span {...stylex.props(styles.seenName, styles.seenNext)}>{m.seen_not()}</span>
              <span {...stylex.props(styles.strong, people > seen && styles.due)}>
                {m.figure_people({ count: people - seen })}
              </span>
            </span>
          )}
          <span aria-hidden {...stylex.props(styles.keys)}>
            <span {...stylex.props(styles.keyMiddle)} />
            {m.figures_median()}
            <span {...stylex.props(styles.keyHalf)} />
            {m.figures_half()}
          </span>
        </div>
        <table aria-busy={stale} {...stylex.props(styles.table, stale && styles.stale)}>
          <thead>
            <tr>
              <th scope="col" {...stylex.props(styles.head, styles.nameCell)}>
                <VisuallyHidden>{m.own_group()}</VisuallyHidden>
              </th>
              <th scope="col" {...stylex.props(styles.head)}>
                {m.figures_mean()}
              </th>
              <th scope="col" {...stylex.props(styles.head, styles.strip)}>
                {m.figures_lies()}
              </th>
              {[
                m.figures_median(),
                m.figures_deviation(),
                m.figures_lowest(),
                m.figures_highest(),
              ].map((head) => (
                <th key={head} scope="col" {...stylex.props(styles.head)}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id ?? 'total'} data-row={row.id ?? 'total'}>
                <th
                  scope="row"
                  title={nameOf(row)}
                  {...stylex.props(styles.cell, styles.nameCell, row.id === null && styles.strong)}
                >
                  {nameOf(row)}
                </th>
                <td {...stylex.props(styles.cell, styles.strong)}>{points(row.mean)}</td>
                <td {...stylex.props(styles.cell, styles.strip)}>
                  <div {...stylex.props(styles.drawn)}>
                    <Lie lie={row} />
                  </div>
                </td>
                {[row.median, row.deviation, row.lowest, row.highest].map((figure, at) => (
                  <td key={at} {...stylex.props(styles.cell, styles.quiet)}>
                    {points(figure)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rest}
      </div>
    </section>
  )
}
