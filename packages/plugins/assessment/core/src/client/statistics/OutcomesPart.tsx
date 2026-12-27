import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ReviewsDto } from './dto.ts'
import { percent, useWhole } from './format.ts'
import { tones } from './marks.stylex.ts'
import { part, table } from './part-styles.ts'
import { shareOut } from './pieces.ts'
import * as m from '#messages'

// What became of a conclusion that was looked at once more, and why claims
// were refused.

const styles = stylex.create({
  both: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 56,
    rowGap: 28,
    paddingBlock: '24px 4px',
    paddingInline: 36,
  },
  bothPhone: { paddingBlock: '20px 4px', paddingInline: 16 },
  half: { minWidth: 0, flexGrow: 1, flexBasis: 440 },
  halfPhone: { flexBasis: '100%' },
  named: { display: 'flex', alignItems: 'baseline', gap: 12 },
  again: {
    display: 'grid',
    gridTemplateColumns: '96px minmax(0, 1fr) 58px 58px 62px',
    alignItems: 'center',
    columnGap: 14,
  },
  againPhone: { gridTemplateColumns: '92px minmax(0, 1fr) 40px 40px 60px', columnGap: 10 },
  reason: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) 112px 62px 46px',
    alignItems: 'center',
    columnGap: 14,
  },
  reasonPhone: { gridTemplateColumns: 'minmax(0, 1fr) 44px 46px', columnGap: 10 },
  heads: {
    paddingBlock: '4px 8px',
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  line: {
    minHeight: 40,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  endHead: { textAlign: 'end' },
  // one key under the other where both have no room beside each other
  legend: { display: 'flex', flexWrap: 'wrap', columnGap: 14, rowGap: 2 },
  legendPhone: { columnGap: 8 },
  key: { display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' },
  keyPhone: { gap: 4 },
  swatch: { width: 7, height: 11, borderRadius: 1.5 },
  cuts: { display: 'flex', height: 13, gap: 2 },
  cut: { minWidth: 0, width: 6, flexShrink: 1, borderRadius: 1.5 },
  kept: { backgroundColor: tones.grey2 },
  changed: { backgroundColor: tones.ink },
  bits: { display: 'flex', height: 10, gap: 2 },
  bit: { flexGrow: 1, flexBasis: 0, borderRadius: 1.5, backgroundColor: tones.bare },
  bitOn: { backgroundColor: tones.grey5 },
  none: { margin: 0, paddingBlock: 10, color: tokens.mutedForeground },
})

const CUTS = 34
/** any more in the hand, and the gaps between them take all the room there is */
const CUTS_PHONE = 16
const BITS = 14

const BY: Readonly<Record<ReviewsDto['again'][number]['by'], () => string>> = {
  later: m.statistics_againLater,
  appeal: m.statistics_againAppeal,
  reopen: m.statistics_againReopen,
  anew: m.statistics_againAnew,
}

export function OutcomesPart({ told, compact }: { told: ReviewsDto; compact: boolean }) {
  const whole = useWhole()
  const cuts = compact ? CUTS_PHONE : CUTS
  const { again, reasons } = told
  const all = reasons.reduce((sum, { many }) => sum + many, 0)
  const most = Math.max(1, ...reasons.map(({ many }) => many))
  return (
    <div {...stylex.props(styles.both, compact && styles.bothPhone)}>
      <section
        aria-label={m.statistics_again()}
        {...stylex.props(styles.half, compact && styles.halfPhone)}
      >
        <h2 {...stylex.props(part.heading)}>{m.statistics_again()}</h2>
        <div role="table" aria-label={m.statistics_again()}>
          <div
            role="row"
            {...stylex.props(styles.again, compact && styles.againPhone, styles.heads)}
          >
            <span role="columnheader">{m.statistics_againBy()}</span>
            <span aria-hidden {...stylex.props(styles.legend, compact && styles.legendPhone)}>
              <span {...stylex.props(styles.key, compact && styles.keyPhone)}>
                <span {...stylex.props(styles.swatch, styles.kept)} />
                {m.statistics_kept()}
              </span>
              <span {...stylex.props(styles.key, compact && styles.keyPhone)}>
                <span {...stylex.props(styles.swatch, styles.changed)} />
                {m.statistics_changed()}
              </span>
            </span>
            <span role="columnheader" {...stylex.props(styles.endHead)}>
              {m.statistics_times()}
            </span>
            <span role="columnheader" {...stylex.props(styles.endHead)}>
              {m.statistics_changed()}
            </span>
            <span role="columnheader" {...stylex.props(styles.endHead)}>
              {m.statistics_changeRate()}
            </span>
          </div>
          {again.map(({ by, many, other }) => {
            // as many cuts as there are, while that is not too many to be drawn
            const [kept = 0, changed = 0] =
              many <= cuts ? [many - other, other] : shareOut([many - other, other], cuts)
            return (
              <div
                key={by}
                role="row"
                {...stylex.props(styles.again, compact && styles.againPhone, styles.line)}
              >
                <span role="rowheader" {...stylex.props(table.strong)}>
                  {BY[by]()}
                </span>
                <span aria-hidden {...stylex.props(styles.cuts)}>
                  {Array.from({ length: kept + changed }, (_, at) => (
                    <span
                      key={at}
                      {...stylex.props(styles.cut, at < kept ? styles.kept : styles.changed)}
                    />
                  ))}
                </span>
                <span role="cell" {...stylex.props(table.end)}>
                  {whole(many)}
                </span>
                <span role="cell" {...stylex.props(table.end)}>
                  {whole(other)}
                </span>
                <span role="cell" {...stylex.props(table.end, table.strong)}>
                  {many === 0 ? '' : percent(other / many)}
                </span>
              </div>
            )
          })}
        </div>
      </section>
      <section
        aria-label={m.statistics_reasons()}
        {...stylex.props(styles.half, compact && styles.halfPhone)}
      >
        <div {...stylex.props(styles.named)}>
          <h2 {...stylex.props(part.heading)}>{m.statistics_reasons()}</h2>
          {all > 0 && (
            <span {...stylex.props(part.quiet)}>{m.statistics_timesMany({ count: all })}</span>
          )}
        </div>
        {reasons.length === 0 ? (
          <p {...stylex.props(styles.none)}>{m.statistics_noReasons()}</p>
        ) : (
          <div role="table" aria-label={m.statistics_reasons()}>
            <div
              role="row"
              {...stylex.props(styles.reason, compact && styles.reasonPhone, styles.heads)}
            >
              <span role="columnheader">{m.statistics_reason()}</span>
              {!compact && <span aria-hidden />}
              <span role="columnheader" {...stylex.props(styles.endHead)}>
                {m.statistics_times()}
              </span>
              <span role="columnheader" {...stylex.props(styles.endHead)}>
                {m.statistics_share()}
              </span>
            </div>
            {reasons.map(({ reasonId, words, many }) => (
              <div
                key={reasonId}
                role="row"
                {...stylex.props(styles.reason, compact && styles.reasonPhone, styles.line)}
              >
                <span role="rowheader" title={words} {...stylex.props(table.clip)}>
                  {words}
                </span>
                {!compact && (
                  <span aria-hidden {...stylex.props(styles.bits)}>
                    {Array.from({ length: BITS }, (_, at) => (
                      <span
                        key={at}
                        {...stylex.props(
                          styles.bit,
                          at < Math.max(1, Math.round((many / most) * BITS)) && styles.bitOn,
                        )}
                      />
                    ))}
                  </span>
                )}
                <span role="cell" {...stylex.props(table.end)}>
                  {whole(many)}
                </span>
                <span role="cell" {...stylex.props(table.end, part.quiet)}>
                  {percent(many / Math.max(1, all), 0)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
