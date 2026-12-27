import * as stylex from '@stylexjs/stylex'
import { OutlineColumns, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { DayBars } from '@qualy/web-table/day-bars'
import * as m from '#messages'

// How much AI was used lately: a few figures, and a column of small pieces to
// each of the days.

const styles = stylex.create({
  figures: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 34,
    rowGap: 8,
    margin: 0,
    marginBlockEnd: 16,
  },
  figure: { display: 'flex', flexDirection: 'column-reverse' },
  many: {
    margin: 0,
    fontSize: 20,
    lineHeight: '26px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  unit: { marginInlineStart: 3, fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  what: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
})

export interface Figure {
  readonly what: string
  readonly unit: string
  /** missing while it is being counted */
  readonly many: number | undefined
}

export function Figures({ of }: { of: readonly Figure[] }) {
  return (
    <dl {...stylex.props(styles.figures)}>
      {of.map(({ what, unit, many }) => (
        <div key={what} {...stylex.props(styles.figure)}>
          <dt {...stylex.props(styles.what)}>{what}</dt>
          <dd {...stylex.props(styles.many)}>
            {many === undefined ? (
              <Words w={36} h={14} />
            ) : (
              <>
                {m.figure({ count: many })}
                <span {...stylex.props(styles.unit)}>{unit}</span>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function Days({
  starts,
  days,
  height = 58,
}: {
  starts: readonly number[] | undefined
  days: readonly number[] | undefined
  height?: number
}) {
  return starts === undefined || days === undefined ? (
    <>
      <OutlineColumns height={height} columns={30} />
      <Words w={48} h={9} xstyle={axis.line} />
    </>
  ) : (
    <DayBars
      today
      height={height}
      starts={starts}
      days={days.map((many) => ({ many, failed: 0 }))}
      says={({ many }) => m.use_onDay({ count: many })}
    />
  )
}

// as tall as the days named under the columns
const axis = stylex.create({ line: { marginBlockStart: 6, fontSize: 12, lineHeight: '18px' } })
