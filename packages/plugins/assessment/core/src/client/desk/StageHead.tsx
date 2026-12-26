import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { FilterIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Bone, OutlineRing, OutlineStrip } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { FlowStage } from '../batch/flow.ts'
import { type Elapsed, spanOf } from '../batch/progress.ts'
import { useWhen } from '../batch/when.ts'
import { StageAxis } from './StageAxis.tsx'
import { StageDial } from './StageDial.tsx'
import { inForceOf, scopeOf } from './stages.ts'
import * as m from '#messages'

// Where the round is: the stage in force with what is left of it, and the
// whole of it as an axis, with what falls due marked on it.

const styles = stylex.create({
  head: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: { default: 40, [breakpoints.phone]: 18 },
    rowGap: { default: 20, [breakpoints.phone]: 12 },
    paddingBlockStart: { default: 10, [breakpoints.phone]: 16 },
    paddingBlockEnd: { default: 20, [breakpoints.phone]: 14 },
    paddingInline: { default: 36, [breakpoints.phone]: layout.pageGutter },
  },
  words: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 420, [breakpoints.phone]: 180 },
  },
  names: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
    rowGap: 2,
  },
  name: {
    margin: 0,
    fontSize: { default: 24, [breakpoints.phone]: 22 },
    lineHeight: { default: '34px', [breakpoints.phone]: '30px' },
    fontWeight: 600,
    letterSpacing: '-0.02em',
    textWrap: 'pretty',
  },
  when: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  whole: {
    marginInlineStart: { default: 'auto', [breakpoints.phone]: -8 },
    marginInlineEnd: { default: -10, [breakpoints.phone]: 0 },
    height: { default: 30, [breakpoints.phone]: 40 },
    paddingInline: { default: 10, [breakpoints.phone]: 8 },
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  under: { display: 'flex', alignItems: 'flex-start', gap: 20 },
  bones: { display: 'flex', flexDirection: 'column', gap: 14 },
  track: { marginBlockStart: 16 },
  says: {
    margin: 0,
    minWidth: 0,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  scope: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    margin: 0,
    marginBlockStart: 2,
    fontSize: 13.5,
    lineHeight: '22px',
    fontWeight: 500,
    overflowWrap: 'anywhere',
  },
  scopeGlyph: { width: 14, height: 14, marginInlineEnd: -7, color: tokens.mutedForeground },
  legend: {
    display: 'flex',
    height: 22,
    flexShrink: 0,
    alignItems: 'center',
    gap: 7,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  legendMark: { width: 7, height: 13, borderRadius: 1.5, backgroundColor: marks.due },
  axis: { marginBlockStart: 12, flexBasis: { default: 'auto', [breakpoints.phone]: '100%' } },
  // ---- the whole plan ----
  plan: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
    maxHeight: 'min(440px, 70dvh)',
    overflowY: 'auto',
  },
  planPanel: { paddingBlock: 8, paddingInline: 20 },
  planHere: {
    flexBasis: '100%',
    paddingBlock: 2,
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  step: {
    display: 'flex',
    gap: 14,
    paddingBlock: 12,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  dot: {
    flexShrink: 0,
    boxSizing: 'border-box',
    width: 9,
    height: 9,
    marginBlockStart: 7,
    borderRadius: 5,
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: marks.past,
  },
  dotPast: { borderColor: 'transparent', backgroundColor: marks.past },
  dotNow: { borderColor: 'transparent', backgroundColor: tokens.foreground },
  stepWords: { minWidth: 0 },
  stepLine: { display: 'flex', flexWrap: 'wrap', columnGap: 10 },
  stepName: { fontSize: 14, lineHeight: '22px', fontWeight: 500 },
  stepNow: { fontWeight: 600 },
  stepWhen: { fontSize: 13, lineHeight: '22px', color: tokens.mutedForeground },
  stepSays: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
})

/** a length of time as the dial says it: the larger unit big, the smaller under it */
const dialWords = ({ unit, value, rest }: Elapsed): { big: string; small: string | null } =>
  unit === 'days'
    ? {
        big: m.span_days({ days: value }),
        small: rest > 0 ? m.span_hours({ hours: rest }) : null,
      }
    : unit === 'hours'
      ? {
          big: m.span_hours({ hours: value }),
          small: rest > 0 ? m.span_minutes({ minutes: rest }) : null,
        }
      : {
          big: m.span_minutes({ minutes: Math.max(1, unit === 'minutes' ? value : 0) }),
          small: null,
        }

export function StageHead({
  stages,
  pending = false,
  status,
  now,
  dues,
  near,
}: {
  stages: readonly FlowStage[]
  /** the timetable is on its way: nothing is said of where the round is */
  pending?: boolean
  /** the round's own state, for when no stage is in force */
  status: string
  now: number
  /** when something the reader has to do runs out */
  dues: readonly number[]
  near: number | null
}) {
  const when = useWhen()
  const listed = useList()
  const [open, setOpen] = useState(false)
  const { index, stage, spent } = inForceOf(stages, now)
  const first = stages.find((one) => one.at !== null)
  const name =
    stage?.name ??
    (status === 'archived'
      ? m.status_archived()
      : status === 'draft' || (first?.at != null && first.at > now)
        ? m.desk_notBegun()
        : m.desk_between())
  const span = (one: FlowStage): string =>
    one.at === null
      ? m.desk_noTime()
      : one.until === null
        ? one.status === 'ended'
          ? when.moment(one.at)
          : m.desk_openEnded({ at: when.moment(one.at) })
        : m.desk_span({ from: when.moment(one.at), to: when.until(one.until) })
  const said =
    stage !== null
      ? span(stage)
      : first?.at != null && first.at > now
        ? m.desk_begins({ at: when.moment(first.at) })
        : null
  const scope = stage === null ? [] : scopeOf(stage, listed)
  const elapsed =
    stage?.at == null
      ? null
      : stage.until === null
        ? { word: m.desk_running(), ...dialWords(spanOf(now - stage.at)) }
        : { word: m.desk_left(), ...dialWords(spanOf(stage.until - now)) }
  const plan = (
    <ol {...stylex.props(styles.plan)}>
      {stages.map((one) => (
        <li key={one.id} data-status={one.status} {...stylex.props(styles.step)}>
          <span
            aria-hidden
            {...stylex.props(
              styles.dot,
              one.status === 'ended' && styles.dotPast,
              one.status === 'current' && styles.dotNow,
            )}
          />
          <div {...stylex.props(styles.stepWords)}>
            <div {...stylex.props(styles.stepLine)}>
              <span
                {...stylex.props(styles.stepName, one.status === 'current' && styles.stepNow)}
                {...(one.status === 'current' ? { 'aria-current': 'step' as const } : {})}
              >
                {one.name}
              </span>
              <span {...stylex.props(styles.stepWhen)}>{span(one)}</span>
            </div>
            {one.description.trim() !== '' && (
              <p {...stylex.props(styles.stepSays)}>{one.description}</p>
            )}
            {one.note.trim() !== '' && <p {...stylex.props(styles.stepSays)}>{one.note}</p>}
            {scopeOf(one, listed).map((says) => (
              <p key={says} data-scope {...stylex.props(styles.stepSays)}>
                {says}
              </p>
            ))}
          </div>
        </li>
      ))}
    </ol>
  )
  const scoped = scope.length > 0 && (
    <p data-testid="stage-only" {...stylex.props(styles.scope)}>
      <FilterIcon aria-hidden {...stylex.props(styles.scopeGlyph)} />
      {scope.map((says) => (
        <span key={says}>{says}</span>
      ))}
    </p>
  )
  const axis = stages.some((one) => one.at !== null) && (
    <StageAxis
      stages={stages.map((one) => ({ name: one.name, from: one.at }))}
      current={index}
      now={now}
      dues={dues}
      near={near}
    />
  )
  const dial = (size: number) =>
    elapsed !== null && (
      <StageDial
        spent={spent}
        above={elapsed.word}
        big={elapsed.big}
        small={elapsed.small}
        label={m.desk_dial({
          stage: name,
          word: elapsed.word,
          time: elapsed.small === null ? elapsed.big : `${elapsed.big} ${elapsed.small}`,
        })}
        size={size}
      />
    )
  if (pending)
    return (
      <header aria-busy="true" {...stylex.props(styles.head)}>
        <AtWidth from={768}>
          <OutlineRing size={140} thick={16} />
        </AtWidth>
        <AtWidth below={768}>
          <OutlineRing size={116} thick={14} />
        </AtWidth>
        <div {...stylex.props(styles.words, styles.bones)}>
          <Bone w={168} h={22} />
          <Bone w="42%" />
          <div {...stylex.props(styles.track)}>
            <OutlineStrip legend={0} />
          </div>
        </div>
      </header>
    )
  return (
    <header data-testid="stage-head" {...stylex.props(styles.head)}>
      <AtWidth from={768}>{dial(140)}</AtWidth>
      <AtWidth below={768}>{dial(116)}</AtWidth>
      <div {...stylex.props(styles.words)}>
        <div {...stylex.props(styles.names)}>
          <h1 {...stylex.props(styles.name)}>{name}</h1>
          {said !== null && <span {...stylex.props(styles.when)}>{said}</span>}
          <AtWidth from={768}>
            {stages.length > 0 && (
              <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={stylex.props(styles.whole).className}
                  >
                    {m.desk_allStages()}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  width={460}
                  aria-label={m.desk_allStages()}
                  xstyle={styles.planPanel}
                >
                  {plan}
                </PopoverContent>
              </Popover>
            )}
          </AtWidth>
        </div>
        <AtWidth from={768}>
          <div {...stylex.props(styles.under)}>
            <p {...stylex.props(styles.says)}>{stage?.description ?? ''}</p>
            {dues.length > 0 && (
              <span {...stylex.props(styles.legend)}>
                <span aria-hidden {...stylex.props(styles.legendMark)} />
                {m.desk_dueMark()}
              </span>
            )}
          </div>
          {scoped}
          <div {...stylex.props(styles.axis)}>{axis}</div>
        </AtWidth>
        <AtWidth below={768}>
          {scoped}
          {stages.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className={stylex.props(styles.whole).className}
            >
              {m.desk_allStages()}
            </Button>
          )}
        </AtWidth>
      </div>
      <AtWidth below={768}>
        {open && <div {...stylex.props(styles.planHere)}>{plan}</div>}
        <div {...stylex.props(styles.axis)}>{axis}</div>
      </AtWidth>
    </header>
  )
}
