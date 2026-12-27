import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { noAutofill } from '@qualy/ui/autofill'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { amountOf, nearLine, type Spread } from '../../statistics/figures.ts'
import { score } from './format.ts'
import { tones } from './marks.stylex.ts'
import type { StatisticsAt } from './use-place.ts'
import type { QuotaMoves } from './use-quota.ts'
import { sheet } from './widths.stylex.ts'
import * as m from '#messages'

// How many get a place, set as a share of the people or as a number of them,
// and what that comes to: the score that takes the last place, how far the
// next one is from it, and how many stand so close to the line that one claim
// would move them over it.

const styles = stylex.create({
  // under the chart its three parts stand beside one another
  panel: {
    display: { default: 'block', [sheet.tight]: 'grid' },
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    columnGap: 36,
  },
  panelPhone: { display: 'block' },
  head: { display: 'flex', minHeight: 30, alignItems: 'center' },
  title: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  modes: { marginInlineStart: 'auto' },
  field: {
    boxSizing: 'border-box',
    display: 'flex',
    height: 42,
    alignItems: 'center',
    marginBlockStart: 10,
    paddingInline: 13,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: tokens.border, ':focus-within': tokens.focusRing },
    borderRadius: 9,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surface,
    boxShadow: { default: 'none', ':focus-within': `0 0 0 1px ${tokens.focusRing}` },
    cursor: 'text',
  },
  fieldPhone: { height: 46 },
  number: {
    minWidth: 0,
    flexGrow: 1,
    paddingInline: 10,
    borderWidth: 0,
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: 16,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    textAlign: 'end',
    color: tokens.foreground,
    backgroundColor: 'transparent',
  },
  quick: { display: 'flex', gap: 2, marginBlockStart: 6, marginInline: -4 },
  one: {
    height: 28,
    flexGrow: 1,
    flexBasis: 0,
    borderRadius: 7,
    fontSize: 13,
    fontVariantNumeric: 'tabular-nums',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  onePhone: { height: 44 },
  oneOn: {
    fontWeight: 600,
    backgroundColor: { default: tones.grey1, ':hover': tones.grey1 },
  },
  facts: {
    margin: 0,
    marginBlockStart: { default: 12, [sheet.tight]: 0 },
    paddingBlockStart: { default: 8, [sheet.tight]: 0 },
    borderBlockStartWidth: { default: 1, [sheet.tight]: 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  factsPhone: { marginBlockStart: 12, paddingBlockStart: 8, borderBlockStartWidth: 1 },
  fact: { display: 'flex', minHeight: 32, alignItems: 'center' },
  term: { color: tokens.mutedForeground },
  value: {
    margin: 0,
    marginInlineStart: 'auto',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  near: {
    alignSelf: 'start',
    marginBlockStart: { default: 8, [sheet.tight]: 0 },
    paddingBlock: '10px 11px',
    paddingInline: 13,
    borderRadius: 10,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
    boxShadow: `0 0 0 1px color-mix(in oklab, ${tokens.warning} 38%, ${tokens.surface})`,
  },
  nearPhone: { marginBlockStart: 8 },
  nearLine: { display: 'flex', minHeight: 24, alignItems: 'center' },
  nearSet: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  within: {
    boxSizing: 'border-box',
    width: 54,
    height: 26,
    paddingInline: 6,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: tokens.border, ':focus-visible': tokens.focusRing },
    borderRadius: 6,
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: 13,
    fontVariantNumeric: 'tabular-nums',
    textAlign: 'center',
    color: tokens.foreground,
    backgroundColor: tokens.surface,
  },
  withinPhone: { height: 34, fontSize: 16 },
  list: {
    marginInlineStart: 'auto',
    minHeight: 26,
    padding: 0,
    fontSize: 13,
    color: { default: tokens.surfaceMutedForeground, ':disabled': tokens.mutedForeground },
    textDecorationLine: 'underline',
    textDecorationColor: tokens.border,
    textUnderlineOffset: 4,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  listPhone: { minHeight: 44 },
})

/** what is chosen as often as not, as shares and as round numbers of about as many */
const SHARES = [5, 10, 20, 30]

export function QuotaPanel({
  spread,
  moves,
  at,
  onList,
  compact,
}: {
  spread: Spread
  moves: QuotaMoves
  at: StatisticsAt
  onList: () => void
  compact: boolean
}) {
  const { quota, people, places, line } = moves
  const byShare = quota.by === 'share'
  const near = line === null ? 0 : nearLine(spread, line.cut, at.within)
  const quick = byShare
    ? SHARES.map((share) => ({
        key: share,
        name: `${String(share)}%`,
        on: share === quota.share,
        pick: () => moves.toShare(share),
      }))
    : [...new Set(SHARES.map((share) => roundish((people * share) / 100)))].map((many) => ({
        key: many,
        name: m.statistics_peopleMany({ count: many }),
        on: many === places,
        pick: () => moves.toPlaces(many),
      }))
  return (
    <div {...stylex.props(styles.panel, compact && styles.panelPhone)}>
      <div>
        <div {...stylex.props(styles.head)}>
          <h3 {...stylex.props(styles.title)}>{m.statistics_places()}</h3>
          <ToggleGroup
            aria-label={m.statistics_placesBy()}
            size={compact ? 'touch' : 'sm'}
            value={quota.by}
            onValueChange={(by) => moves.toMode(by as typeof quota.by)}
            xstyle={styles.modes}
          >
            <ToggleGroupItem value="share">{m.statistics_byShare()}</ToggleGroupItem>
            <ToggleGroupItem value="places">{m.statistics_byPlaces()}</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <label {...stylex.props(styles.field, compact && styles.fieldPhone)}>
          {m.statistics_first()}
          <Figure
            label={m.statistics_places()}
            value={byShare ? String(quota.share) : String(places)}
            onFigure={(value) => {
              if (value <= 0) return
              if (byShare) moves.toShare(Math.min(100, value))
              else moves.toPlaces(value)
            }}
            xstyle={styles.number}
          />
          {byShare ? '%' : m.statistics_personUnit()}
        </label>
        <div {...stylex.props(styles.quick)}>
          {quick.map(({ key, name, on, pick }) => (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={pick}
              {...stylex.props(styles.one, compact && styles.onePhone, on && styles.oneOn)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <dl {...stylex.props(styles.facts, compact && styles.factsPhone)}>
        {[
          [m.statistics_places(), m.statistics_peopleMany({ count: places })],
          [m.statistics_cut(), line === null ? '' : score(line.cut)],
          [
            m.statistics_next(),
            line === null || line.next === null ? m.statistics_none() : score(line.cut - line.next),
          ],
        ].map(([name, says]) => (
          <div key={name} {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.term)}>{name}</dt>
            <dd {...stylex.props(styles.value)}>{says}</dd>
          </div>
        ))}
      </dl>
      <div
        role="group"
        aria-label={m.statistics_near()}
        {...stylex.props(styles.near, compact && styles.nearPhone)}
      >
        <div {...stylex.props(styles.nearLine)}>
          <span>{m.statistics_near()}</span>
          <span {...stylex.props(styles.value)}>{m.statistics_peopleMany({ count: near })}</span>
        </div>
        <div {...stylex.props(styles.nearSet)}>
          {m.statistics_eitherSide()}
          <Figure
            label={m.statistics_nearWithin()}
            value={amountOf(at.within)}
            onFigure={(value) => {
              if (value >= 0 && value < 10_000) at.go({ within: Math.round(value * 100) })
            }}
            xstyle={compact ? [styles.within, styles.withinPhone] : styles.within}
          />
          {m.statistics_pointUnit()}
          <button
            type="button"
            disabled={near === 0}
            onClick={onList}
            {...stylex.props(styles.list, compact && styles.listPhone)}
          >
            {m.statistics_nearList()}
          </button>
        </div>
      </div>
    </div>
  )
}

/** a number near this one that somebody would name: its first figure and noughts */
const roundish = (many: number): number => {
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, many)))
  return Math.max(1, Math.round(many / unit) * unit)
}

/**
 * A figure that is written over: what is typed counts as it is typed, as far
 * as it can be read, and what is left behind is what counts.
 */
function Figure({
  label,
  value,
  onFigure,
  xstyle,
}: {
  label: string
  value: string
  onFigure: (value: number) => void
  xstyle: stylex.StyleXStyles
}) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      {...noAutofill}
      value={typed ?? value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        const said = event.currentTarget.value
        setTyped(said)
        const figure = Number(said)
        if (said.trim() !== '' && Number.isFinite(figure)) onFigure(figure)
      }}
      onBlur={() => setTyped(null)}
      {...stylex.props(xstyle)}
    />
  )
}
