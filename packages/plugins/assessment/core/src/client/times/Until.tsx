import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PhaseGatedCode } from '../../permission-codes.ts'
import { assessmentApi } from '../api.ts'
import { useDeadlineNow } from '../batch/deadline-clock.ts'
import { type FlowStage, stagesOf } from '../batch/flow.ts'
import { PERMISSION_WORDS } from '../phase/operation-words.ts'
import { LAST, standingOf, windowsOf } from './acts.ts'
import { LeftRing } from './marks.tsx'
import { openTimes } from './open.ts'
import { useActSaid } from './said.ts'

const TIGHT = '@container folio-name (max-width: 470px)'

// Beside the name of a page: until when what is done there may be done, or
// when it may be again. Pressed, it opens the timetable act by act.

const styles = stylex.create({
  key: {
    display: 'inline-flex',
    minHeight: { default: 30, [breakpoints.phone]: 40 },
    // the room it is given, and the margin its words are set back by on either side
    maxWidth: 'calc(100% + 18px)',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    // its words stand where the words above or before it do
    marginInline: -9,
    paddingInline: 9,
    borderRadius: tokens.radiusMd,
    fontSize: 13,
    lineHeight: '18px',
    textAlign: 'start',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  // its last minutes, which nobody should have to look for
  last: {
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 16%, transparent)`,
  },
  word: { whiteSpace: 'nowrap' },
  // where all of it has no room beside the name, how long is left goes on
  // standing there; what is done and to which minute are in the timetable
  act: { display: { default: 'inline', [breakpoints.phone]: 'none', [TIGHT]: 'none' } },
  at: { display: { default: 'inline', [TIGHT]: 'none' } },
  left: { fontWeight: 500, color: tokens.foreground, whiteSpace: 'nowrap' },
  soon: { fontWeight: 600, color: tokens.warningForeground },
})

/** the stages as they are for one item alone */
const forItem = (stages: readonly FlowStage[], title: string): readonly FlowStage[] =>
  stages.map((stage) =>
    stage.onlyItems === null
      ? stage
      : {
          ...stage,
          onlyItems: null,
          operations: stage.onlyItems.includes(title) ? stage.operations : [],
        },
  )

export function Until({
  batchId,
  code,
  item,
}: {
  batchId: string
  code: PhaseGatedCode
  /** the one item the page is about, by its name; left out, it is about all of them */
  item?: string
}) {
  const query = useApiQuery(assessmentApi)
  const { data } = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
  })
  const stages = useMemo(() => {
    const all = stagesOf(data?.timeline ?? [])
    return item === undefined ? all : forItem(all, item)
  }, [data, item])
  const here = standingOf(code, stages, 0).here
  const now = useDeadlineNow(here?.until ?? null)
  const said = useActSaid(stages, now)
  // a round that never opens it says nothing of it here
  if (windowsOf(code, stages).length === 0) return null
  const { kind, now: stand, after } = said(code)
  const { left } = standingOf(code, stages, now)
  const counted = left !== null && here !== undefined
  return (
    <button
      type="button"
      data-testid="until"
      data-act={code}
      data-kind={kind}
      aria-haspopup="dialog"
      onClick={() => openTimes('act')}
      {...stylex.props(styles.key, kind === 'last' && styles.last)}
    >
      {counted && (
        <LeftRing
          size={17}
          weight={3.6}
          pieces={7}
          full={
            kind === 'last'
              ? left / LAST
              : here.from === null || here.until === null
                ? null
                : left / (here.until - here.from)
          }
          due={kind !== 'open'}
        />
      )}
      <span {...stylex.props(styles.word, counted && styles.act)}>
        {PERMISSION_WORDS[code].label()}
      </span>
      {counted ? (
        <>
          <span {...stylex.props(styles.word, styles.at)}>{stand.at}</span>
          <span {...stylex.props(styles.left, kind !== 'open' && styles.soon)}>{stand.text}</span>
        </>
      ) : here !== undefined ? (
        <span>{stand.at ?? stand.text}</span>
      ) : (
        <>
          {kind === 'shut' && <span {...stylex.props(styles.word)}>{stand.text}</span>}
          {after !== null && <span>{after.text}</span>}
        </>
      )}
    </button>
  )
}
