import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { points } from '@qualy/web-table/points'
import { type Statement } from '@qualy/plugin-assessment/client/round'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { SeenMine, SeenPlace, SeenStanding } from '../api.ts'
import { LevelColumn, LevelMenu } from './Levels.tsx'
import { useMark } from './mark.ts'
import { Lies, Reached } from './Lies.tsx'
import { type Neighbour, PlaceRing, ScoreRing } from './OwnRing.tsx'
import { reachedOf, type ScoreRow, scoreRows } from './own.ts'
import { topShare } from './rings.ts'
import * as m from '#messages'

// Somebody's own result, always the same size in the same place: where they
// stand in the unit they chose and how what they came to lies among the
// others of it; or, where no places are told, how much of what can be had
// they got.

const styles = stylex.create({
  band: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 40,
    rowGap: 20,
    paddingBlock: 20,
    paddingInline: 36,
    borderBlockStyle: 'solid',
    borderBlockWidth: 1,
    borderBlockColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  bandPhone: { display: 'block', paddingBlock: '14px 12px', paddingInline: 16 },
  figures: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 400 },
  who: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 12,
    rowGap: 2,
    paddingBlockEnd: 8,
  },
  name: { margin: 0, fontSize: 18, lineHeight: '26px', fontWeight: 600, letterSpacing: '-0.01em' },
  fact: { fontSize: 13, color: tokens.mutedForeground },
  // ---- the rows at a desk ----
  table: { width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' },
  head: {
    padding: 0,
    paddingInlineStart: 18,
    fontSize: 12.5,
    lineHeight: '18px',
    fontWeight: 400,
    textAlign: 'end',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  cell: { height: 37, padding: 0, paddingInlineStart: 18, textAlign: 'end', whiteSpace: 'nowrap' },
  nameCell: {
    maxWidth: 168,
    paddingInlineStart: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontWeight: 400,
    textAlign: 'start',
  },
  strong: { fontWeight: 600 },
  // whatever room the words leave is the strip's, and what is said over it is
  // cut before it takes any from them
  strip: {
    width: '100%',
    maxWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    textAlign: 'start',
  },
  drawn: { minWidth: 96 },
  cap: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  quiet: { color: tokens.surfaceMutedForeground },
  less: { color: tokens.danger },
  stale: { opacity: 0.55 },
  more: {
    marginBlockStart: 4,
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
  // ---- and on a phone ----
  row: { paddingBlock: '6px 7px' },
  rowLine: { display: 'flex', alignItems: 'baseline', gap: 8 },
  rowName: { minWidth: 0, overflowWrap: 'anywhere' },
  rowGot: { marginInlineStart: 'auto', flexShrink: 0, fontWeight: 600 },
  rowEnd: {
    minWidth: 92,
    flexShrink: 0,
    fontSize: 13,
    textAlign: 'end',
    color: tokens.mutedForeground,
  },
  topShare: {
    margin: 0,
    marginBlockEnd: 4,
    fontSize: 13,
    textAlign: 'center',
    color: tokens.mutedForeground,
  },
})

/** past this many the rest are asked for */
const FIRST = 5

const Got = ({ cents }: { cents: number }) => (
  <span {...stylex.props(styles.strong, cents < 0 && styles.less)}>{points(cents / 100)}</span>
)

const Cap = ({ cents }: { cents: number | null }) =>
  cents === null ? null : (
    <span {...stylex.props(styles.cap)}> {m.ring_outOf({ full: points(cents / 100) })}</span>
  )

/** a difference is written with its sign, whichever way it goes */
const signed = (cents: number) => `${cents > 0 ? '+' : ''}${points(cents / 100)}`

const shareWord = (row: ScoreRow) => {
  const share = reachedOf(row)
  return share === null ? '' : m.share_reached({ share: (share * 100).toFixed(1) })
}

type Against = NonNullable<SeenStanding['rows']>[number]

interface Rows {
  readonly rows: readonly ScoreRow[]
  /** how the others of the unit did, by group; null where the unit says nothing of it */
  readonly against: ReadonlyMap<string | null, Against> | null
  readonly unit: string
  readonly stale: boolean
}

const byOf = (row: ScoreRow, other: Against | undefined) =>
  other === undefined ? null : row.cents - Math.round(Number(other.mean) * 100)

function DeskRows({ rows, against, unit, stale }: Rows) {
  const capped = rows.some(({ fullCents }) => fullCents !== null)
  return (
    <table {...stylex.props(styles.table)}>
      <thead>
        <tr>
          <th scope="col" {...stylex.props(styles.head, styles.nameCell)}>
            <VisuallyHidden>{m.own_group()}</VisuallyHidden>
          </th>
          <th scope="col" {...stylex.props(styles.head)}>
            {against === null ? m.own_points() : m.results_self()}
          </th>
          {against === null ? (
            <td aria-hidden {...stylex.props(styles.head, styles.strip)} />
          ) : (
            <th
              scope="col"
              title={m.own_lies({ unit })}
              {...stylex.props(styles.head, styles.strip)}
            >
              {m.own_lies({ unit })}
            </th>
          )}
          {against === null ? (
            capped && (
              <th scope="col" {...stylex.props(styles.head)}>
                {m.own_reached()}
              </th>
            )
          ) : (
            <>
              <th scope="col" {...stylex.props(styles.head)}>
                {m.figures_mean()}
              </th>
              <th scope="col" {...stylex.props(styles.head)}>
                {m.own_by()}
              </th>
            </>
          )}
        </tr>
      </thead>
      <tbody aria-busy={stale} {...stylex.props(stale && styles.stale)}>
        {rows.map((row) => {
          const other = against?.get(row.id)
          const by = byOf(row, other)
          return (
            <tr key={row.id ?? 'total'} data-row={row.id ?? 'total'}>
              <th
                scope="row"
                title={row.name}
                {...stylex.props(styles.cell, styles.nameCell, row.id === null && styles.strong)}
              >
                {row.name}
              </th>
              <td {...stylex.props(styles.cell)}>
                <Got cents={row.cents} />
                {against === null && <Cap cents={row.fullCents} />}
              </td>
              <td {...stylex.props(styles.cell, styles.strip)}>
                <div {...stylex.props(styles.drawn)}>
                  {against === null ? (
                    <Reached share={reachedOf(row)} strong={row.id === null} />
                  ) : (
                    <Lies bins={other?.bins ?? null} at={other?.at} />
                  )}
                </div>
              </td>
              {against === null ? (
                capped && <td {...stylex.props(styles.cell, styles.quiet)}>{shareWord(row)}</td>
              ) : (
                <>
                  <td {...stylex.props(styles.cell, styles.quiet)}>
                    {other === undefined ? '' : points(other.mean)}
                  </td>
                  <td {...stylex.props(styles.cell, styles.quiet)}>
                    {by === null ? '' : signed(by)}
                  </td>
                </>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function PhoneRows({ rows, against, stale }: Rows) {
  return (
    <div role="list" aria-busy={stale} {...stylex.props(stale && styles.stale)}>
      {rows.map((row) => {
        const other = against?.get(row.id)
        return (
          <div role="listitem" key={row.id ?? 'total'} {...stylex.props(styles.row)}>
            <div {...stylex.props(styles.rowLine)}>
              <span {...stylex.props(styles.rowName, row.id === null && styles.strong)}>
                {row.name}
              </span>
              <span {...stylex.props(styles.rowGot)}>
                <Got cents={row.cents} />
                {against === null && <Cap cents={row.fullCents} />}
              </span>
              {other !== undefined && (
                <span {...stylex.props(styles.rowEnd)}>
                  {m.own_meanShort({ mean: points(other.mean) })}
                </span>
              )}
            </div>
            {against === null ? (
              <Reached share={reachedOf(row)} strong={row.id === null} low />
            ) : (
              <Lies bins={other?.bins ?? null} at={other?.at} low />
            )}
          </div>
        )
      })}
    </div>
  )
}

export function OwnBand({
  mine,
  statement,
  place,
  standing,
  stale,
  near,
  neighbours,
  onNear,
  onLevel,
  compact,
}: {
  mine: SeenMine
  statement: Statement
  /** the unit places are told in now; null where none are told */
  place: SeenPlace | null
  standing: SeenStanding | undefined
  /** what is said of the others is still of the unit before this one */
  stale: boolean
  near: number | null
  neighbours: ReadonlyMap<number, Neighbour>
  onNear: (at: number | null) => void
  onLevel: (level: string) => void
  compact: boolean
}) {
  const [whole, setWhole] = useState(false)
  const mark = useMark('own', true)
  const all = scoreRows(statement, m.results_total())
  const unit = place?.unit?.name ?? m.level_all()
  const told = {
    // the last one hidden would take the room of the key that shows it
    rows: whole || all.length <= FIRST + 1 ? all : all.slice(0, FIRST),
    // a unit too small to say answers with nothing, and what was got is said instead
    against:
      place === null || standing?.rows === null
        ? null
        : new Map((standing?.rows ?? []).map((row) => [row.id, row])),
    unit,
    stale,
  }
  const more = all.length - FIRST
  const rest = all.length > FIRST + 1 && (
    <button
      type="button"
      aria-expanded={whole}
      onClick={() => setWhole(!whole)}
      {...stylex.props(styles.more, compact && styles.morePhone)}
    >
      {whole ? m.own_fold() : m.own_rest({ count: more })}
    </button>
  )
  const ring =
    place === null ? (
      <ScoreRing statement={statement} small={compact} />
    ) : (
      <PlaceRing
        place={place}
        near={near}
        neighbours={neighbours}
        onNear={onNear}
        small={compact}
      />
    )
  if (compact)
    return (
      <section
        aria-label={m.own_title()}
        data-part="own"
        {...stylex.props(styles.band, styles.bandPhone, mark)}
      >
        {mine.places.length > 1 && place !== null && (
          <LevelMenu places={mine.places} chosen={place.level} onChoose={onLevel} />
        )}
        {ring}
        {place !== null && (
          <p {...stylex.props(styles.topShare)}>
            {m.level_top({ share: topShare(place.place, place.of) })}
          </p>
        )}
        <PhoneRows {...told} />
        {rest}
      </section>
    )
  return (
    <section aria-label={m.own_title()} data-part="own" {...stylex.props(styles.band, mark)}>
      {mine.places.length > 1 && place !== null && (
        <LevelColumn places={mine.places} chosen={place.level} onChoose={onLevel} />
      )}
      {ring}
      <div {...stylex.props(styles.figures)}>
        <div {...stylex.props(styles.who)}>
          <h2 {...stylex.props(styles.name)}>{mine.displayName}</h2>
          {mine.units[0] !== undefined && (
            <span {...stylex.props(styles.fact)}>{mine.units[0].name}</span>
          )}
          {mine.businessNo !== null && (
            <span {...stylex.props(styles.fact)}>{mine.businessNo}</span>
          )}
        </div>
        <DeskRows {...told} />
        {rest}
      </div>
    </section>
  )
}
