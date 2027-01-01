import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { ChevronDownIcon, FilterIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { FlowStage } from '../batch/flow.ts'
import { PERMISSION_WORDS } from '../phase/operation-words.ts'
import { actsOf } from './acts.ts'
import { ActStrip } from './marks.tsx'
import { codesOf, useActSaid } from './said.ts'
import type { Scale } from './scale.ts'
import type { Stand } from './stand.ts'
import { useStageLeft } from './use-stage-left.ts'
import * as m from '#messages'

// The timetable in a narrow column: the stages by name with what is left of
// each, or the acts with the days they are open.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  // ---- stages ----
  stage: {
    display: 'grid',
    gridTemplateColumns: '7px minmax(0, 1fr) auto',
    alignItems: 'baseline',
    columnGap: 12,
    paddingBlock: { default: 6, [breakpoints.phone]: 8 },
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: { default: '20px', [breakpoints.phone]: '22px' },
    color: tokens.mutedForeground,
  },
  here: {
    marginBlock: 2,
    marginInline: -10,
    paddingBlock: 7,
    paddingInline: 10,
    borderRadius: tokens.radiusMd,
    color: tokens.foreground,
    fontWeight: 600,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  mark: {
    alignSelf: 'start',
    width: 7,
    height: 13,
    marginBlockStart: 4,
    borderRadius: 1.5,
    backgroundColor: marks.ahead,
  },
  markPast: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)` },
  markHere: { backgroundColor: tokens.foreground },
  markMore: {
    backgroundColor: 'transparent',
    backgroundImage: `repeating-linear-gradient(color-mix(in oklab, ${tokens.foreground} 32%, transparent) 0 2.5px, transparent 2.5px 5px)`,
  },
  name: { minWidth: 0, overflowWrap: 'anywhere' },
  when: { fontSize: 12.5, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  soon: { color: tokens.warningForeground },
  more: {
    display: 'inline-flex',
    alignItems: 'center',
    justifySelf: 'start',
    gap: 5,
    borderRadius: tokens.radiusSm,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  moreGlyph: { width: 13, height: 13 },
  // ---- acts ----
  acts: { display: 'grid', gap: 15 },
  actsRoomy: { gap: 0 },
  act: { display: 'grid', gap: 5 },
  actRoomy: {
    gap: 7,
    paddingBlock: 15,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  actLine: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: { default: '19px', [breakpoints.phone]: '22px' },
  },
  actName: { minWidth: 0, fontWeight: 500, textWrap: 'var(--q-tidy-wrap)' },
  shut: { fontWeight: 400, color: tokens.mutedForeground },
  actNow: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  actSoon: { fontWeight: 600, color: tokens.warningForeground },
  actWhen: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    fontSize: { default: 12, [breakpoints.phone]: 13 },
    lineHeight: { default: '16px', [breakpoints.phone]: '18px' },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  piece: { whiteSpace: 'nowrap' },
  only: { display: 'inline-flex', alignItems: 'center', gap: 4, marginInlineStart: 8 },
  onlyGlyph: { width: 11, height: 11, flexShrink: 0 },
})

/** how many stages to come are named before the rest are a line */
const AHEAD = 5

export function StageList({ stages, stand }: { stages: readonly FlowStage[]; stand: Stand }) {
  const [behind, setBehind] = useState(false)
  const [ahead, setAhead] = useState(false)
  const leftOf = useStageLeft(stages, stand)
  const here = Math.max(0, stand.index)
  const from = behind || here < 2 ? 0 : here
  const to = ahead || stages.length - here <= AHEAD + 1 ? stages.length : here + AHEAD
  const fold = (text: string, open: () => void) => (
    <li {...stylex.props(styles.stage)}>
      <span aria-hidden {...stylex.props(styles.mark, styles.markMore)} />
      <button type="button" onClick={open} {...stylex.props(styles.more)}>
        {text}
        <ChevronDownIcon aria-hidden {...stylex.props(styles.moreGlyph)} />
      </button>
    </li>
  )
  return (
    <ol data-testid="times-stages" {...stylex.props(styles.list)}>
      {from > 0 && fold(m.times_behind({ count: from }), () => setBehind(true))}
      {stages.slice(from, to).map((stage, offset) => {
        const now = stage.status === 'current'
        return (
          <li
            key={stage.id}
            data-status={stage.status}
            {...(now ? { 'aria-current': 'step' as const } : {})}
            {...stylex.props(styles.stage, now && styles.here)}
          >
            <span
              aria-hidden
              {...stylex.props(
                styles.mark,
                stage.status === 'ended' && styles.markPast,
                now && styles.markHere,
              )}
            />
            <span {...stylex.props(styles.name)}>{stage.name}</span>
            <span {...stylex.props(styles.when, now && stand.loud !== 'open' && styles.soon)}>
              {leftOf(from + offset)}
            </span>
          </li>
        )
      })}
      {to < stages.length &&
        fold(m.times_more({ count: stages.length - to }), () => setAhead(true))}
    </ol>
  )
}

export function ActList({
  stages,
  scale,
  now,
  roomy = false,
}: {
  stages: readonly FlowStage[]
  scale: Scale | null
  now: number
  /** a row for every act, with all that is said of it; otherwise those open at the same times are one */
  roomy?: boolean
}) {
  const said = useActSaid(stages, now)
  const listed = useList()
  const rows = actsOf(codesOf(stages), stages, !roomy)
  if (rows.length === 0) return <p {...stylex.props(styles.list)}>{m.times_opensNone()}</p>
  return (
    <ul
      data-testid="times-acts"
      {...stylex.props(styles.list, styles.acts, roomy && styles.actsRoomy)}
    >
      {rows.map((codes) => {
        const code = codes[0]!
        const { kind, now: here, after, only } = said(code)
        const open = kind !== 'shut' && kind !== 'ahead'
        return (
          <li
            key={code}
            data-act={codes.join(' ')}
            data-kind={kind}
            {...stylex.props(styles.act, roomy && styles.actRoomy)}
          >
            <span {...stylex.props(styles.actLine)}>
              <span {...stylex.props(styles.actName, !open && styles.shut)}>
                {listed(codes.map((one) => PERMISSION_WORDS[one].label()))}
              </span>
              <span
                {...stylex.props(
                  styles.actNow,
                  (kind === 'soon' || kind === 'last') && styles.actSoon,
                )}
              >
                {here.text}
              </span>
            </span>
            {scale !== null && (
              <ActStrip scale={scale} code={code} stages={stages} now={now} height={8} />
            )}
            <span {...stylex.props(styles.actWhen)}>
              {here.at !== null && (after === null || open) && (
                <span {...stylex.props(styles.piece)}>{here.at}</span>
              )}
              {after !== null && (
                <span {...stylex.props(styles.piece)}>
                  {after.text}
                  {only !== null && (
                    <span {...stylex.props(styles.only)}>
                      <FilterIcon aria-hidden {...stylex.props(styles.onlyGlyph)} />
                      {roomy ? only : m.times_someItems()}
                    </span>
                  )}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
