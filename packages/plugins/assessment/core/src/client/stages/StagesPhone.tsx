import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import { usePageQueryState } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FolioRise, FolioSheet } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useLingering } from '@qualy/ui/use-lingering'
import { useNow } from '../batch/use-now.ts'
import { spanWord } from '../claims/words.ts'
import { AddStage } from './AddStage.tsx'
import type { Ask } from './asks.ts'
import { Follower } from './Followers.tsx'
import { NoStages } from './NoStages.tsx'
import type { Stage } from './plan.ts'
import { ChartTools, PlanChart } from './PlanChart.tsx'
import { StageActs } from './StageActs.tsx'
import { StageChanges } from './StageChanges.tsx'
import { StageDot, UnsavedDot } from './StageDot.tsx'
import { StageFacts } from './StageFacts.tsx'
import { StageFields } from './StageFields.tsx'
import { StageMenu } from './StageMenu.tsx'
import { StageRuler } from './StageRuler.tsx'
import { EnterKey } from './StagesSheet.tsx'
import { Unsaved } from './Unsaved.tsx'
import { CHANGES, type StagesPlace } from './use-stages-place.ts'
import type { Stages } from './use-stages.ts'
import { gapSaid, STANDING_WORDS, useStageTimes } from './words.ts'
import { usePlanChart } from './use-plan-chart.ts'
import * as m from '#messages'

const styles = stylex.create({
  head: {
    display: 'flex',
    minHeight: 48,
    alignItems: 'center',
    paddingBlockStart: 12,
    paddingInlineStart: layout.pageGutter,
    paddingInlineEnd: `calc(${layout.pageGutter} - 10px)`,
  },
  title: {
    margin: 0,
    fontSize: 22,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  add: { height: 44, marginInlineStart: 'auto', gap: 6, paddingInline: 10, fontSize: 15 },
  glyph: { width: 17, height: 17 },
  card: {
    marginBlockStart: 4,
    marginInline: layout.pageGutter,
    paddingBlock: '14px 16px',
    paddingInline: 16,
    borderRadius: 14,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}`,
    fontVariantNumeric: 'tabular-nums',
  },
  named: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 600 },
  left: {
    marginInlineStart: 'auto',
    fontSize: 14,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  until: { fontSize: 14, lineHeight: '21px', color: tokens.mutedForeground },
  keys: { display: 'flex', gap: 8, marginBlockStart: 12 },
  key: { height: 44, flexGrow: 1, flexShrink: 1, flexBasis: '0%', borderRadius: 11 },
  gap: {
    margin: 0,
    marginBlockStart: 12,
    marginInline: layout.pageGutter,
    paddingBlock: 10,
    paddingInline: 14,
    borderRadius: 12,
    fontSize: 14,
    lineHeight: '21px',
    textWrap: 'var(--q-tidy-wrap)',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 16%, ${tokens.surface})`,
    color: tokens.warningForeground,
  },
  ways: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    marginBlockStart: 10,
    paddingInline: `${layout.pageGutter} calc(${layout.pageGutter} - 8px)`,
  },
  tools: { display: 'flex', marginInlineStart: 'auto' },
  chart: {
    isolation: 'isolate',
    marginBlockStart: 6,
    paddingInline: layout.pageGutter,
    borderBlockWidth: 1,
    borderBlockStyle: 'solid',
    borderBlockColor: tokens.divider,
    backgroundColor: tokens.surface,
  },
  list: { marginBlockStart: 6 },
  row: {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 86,
    alignItems: 'flex-start',
    gap: 11,
    paddingBlock: 9,
    paddingInline: layout.pageGutter,
    textAlign: 'start',
    fontSize: 15,
    lineHeight: '23px',
    outline: 'none',
    fontVariantNumeric: 'tabular-nums',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  dot: { display: 'flex', height: 23, alignItems: 'center' },
  // the line from one stage to the next
  stem: {
    position: 'absolute',
    insetBlock: '32px -6px',
    insetInlineStart: `calc(${layout.pageGutter} + 4px)`,
    width: 1,
    backgroundColor: tokens.border,
  },
  words: { minWidth: 0, flexGrow: 1 },
  rowName: { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 },
  standing: {
    marginInlineStart: 'auto',
    fontSize: 14,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  when: {
    display: 'block',
    // it breaks between from and until, never within a day and its hour; what
    // somebody wrote instead of a time breaks where the line is full
    wordBreak: 'keep-all',
    overflowWrap: 'anywhere',
    fontSize: 14,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
  },
  opens: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  quiet: { color: tokens.surfaceMutedForeground },
  chevron: {
    width: 16,
    height: 16,
    flexShrink: 0,
    alignSelf: 'center',
    color: tokens.mutedForeground,
  },
  changes: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 54,
    alignItems: 'center',
    marginBlockStart: 10,
    paddingInline: layout.pageGutter,
    borderBlockWidth: 1,
    borderBlockStyle: 'solid',
    borderBlockColor: tokens.divider,
    fontSize: 15,
    fontWeight: 500,
    textAlign: 'start',
  },
  end: { marginInlineStart: 'auto' },
  blank: { paddingInline: layout.pageGutter },
  crumb: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  enter: { width: '100%', height: 44, marginBlockStart: 10, borderRadius: 11 },
  about: { marginBlockStart: 22 },
  menu: { display: 'flex', justifyContent: 'flex-end', marginBlockStart: 14 },
})

/** the stage in force, what is left of it and the two ways on from it */
function InForce({
  work,
  onOpen,
  onAsk,
}: {
  work: Stages
  onOpen: (id: string) => void
  onAsk: (ask: Ask) => void
}) {
  const { stages, shape, may } = work
  const { until, moment } = useStageTimes()
  const now = useNow()
  const stage = stages[shape.now]
  if (stage === undefined) return null
  const next = stages[shape.now + 1]
  return (
    <section aria-label={m.stages_current()} {...stylex.props(styles.card)}>
      <div {...stylex.props(styles.named)}>
        <StageDot standing="now" />
        {stage.name}
        {stage.until !== null && (
          <span {...stylex.props(styles.left)}>
            {m.claims_timeLeft({ left: spanWord(Math.max(0, stage.until - now)) })}
          </span>
        )}
      </div>
      <div {...stylex.props(styles.until)}>
        {stage.until === null
          ? m.stages_from({ at: moment(stage.at!) })
          : m.stages_until({ at: until(stage.until) })}
      </div>
      <StageRuler hand stages={stages} hot={shape.now} onOpen={onOpen} />
      {may && next !== undefined && (
        <div {...stylex.props(styles.keys)}>
          <Button
            variant="outline"
            onClick={() =>
              onAsk({ kind: 'time', index: shape.now + 1, ending: true, dragged: null })
            }
            className={stylex.props(styles.key).className}
          >
            {next.at === null ? m.stages_setEnd() : m.stages_changeEnd()}
          </Button>
          <Button
            variant="outline"
            onClick={() => onAsk({ kind: 'enter', index: shape.now + 1 })}
            className={stylex.props(styles.key).className}
          >
            {m.stages_enterNext()}
          </Button>
        </div>
      )}
    </section>
  )
}

function Row({
  stage,
  last,
  unsaved,
  onOpen,
}: {
  stage: Stage
  last: boolean
  unsaved: boolean
  onOpen: () => void
}) {
  const { span } = useStageTimes()
  return (
    <button type="button" data-stage={stage.id} onClick={onOpen} {...stylex.props(styles.row)}>
      <span {...stylex.props(styles.dot)}>
        <StageDot standing={stage.standing} silent />
      </span>
      {!last && <span aria-hidden {...stylex.props(styles.stem)} />}
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.rowName, stage.standing === 'over' && styles.quiet)}>
          {stage.name}
          {unsaved && <UnsavedDot />}
          <span {...stylex.props(styles.standing)}>{STANDING_WORDS[stage.standing]()}</span>
        </span>
        <span {...stylex.props(styles.when)}>
          {stage.at === null ? stage.note || m.stages_undated() : span(stage)}
        </span>
        <span {...stylex.props(styles.opens)}>
          {stage.opens.length === 0
            ? m.stages_opensNothing()
            : m.stages_opensMany({ count: stage.opens.length })}
        </span>
      </span>
      <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />
    </button>
  )
}

export function StagesPhone({
  work,
  place,
  onAsk,
}: {
  work: Stages
  place: StagesPlace
  onAsk: (ask: Ask) => void
}) {
  const { stages, gaps, may, edits, batch } = work
  const [way, show] = usePageQueryState('show', 'list')
  const [adding, setAdding] = useState(false)
  const chart = usePlanChart(work, true)
  // a sheet on its way down keeps what it was showing
  const open = useLingering(place.at === '' ? null : place.at)
  const index = stages.findIndex(({ id }) => id === open)
  const stage = stages[index]
  const dated = stages.some(({ at }) => at !== null)
  const charted = way === 'chart' && dated
  return (
    <FolioSheet>
      <div {...stylex.props(styles.head)}>
        <h1 {...stylex.props(styles.title)}>{m.phase_tab()}</h1>
        {may && (
          <Button
            variant="ghost"
            onClick={() => setAdding(true)}
            aria-label={m.stages_add()}
            className={stylex.props(styles.add).className}
          >
            <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
            {m.stages_addKey()}
          </Button>
        )}
      </div>
      <InForce work={work} onOpen={place.go} onAsk={onAsk} />
      {gaps.map((gap) => (
        <p key={`${gap.stage}:${gap.opens}`} role="status" {...stylex.props(styles.gap)}>
          {gapSaid(gap)}
        </p>
      ))}
      {stages.length === 0 ? (
        <div {...stylex.props(styles.blank)}>
          <NoStages work={work} />
        </div>
      ) : (
        <>
          {dated && (
            <div {...stylex.props(styles.ways)}>
              <ToggleGroup
                size="touch"
                aria-label={m.stages_ways()}
                value={charted ? 'chart' : 'list'}
                onValueChange={show}
              >
                <ToggleGroupItem value="list">{m.stages_list()}</ToggleGroupItem>
                <ToggleGroupItem value="chart">{m.stages_chartWay()}</ToggleGroupItem>
              </ToggleGroup>
              {charted && (
                <span {...stylex.props(styles.tools)}>
                  <ChartTools chart={chart.chart} now={chart.now} wide />
                </span>
              )}
            </div>
          )}
          {charted ? (
            <section aria-label={m.stages_times()} {...stylex.props(styles.chart)}>
              <PlanChart
                work={work}
                state={chart}
                hand
                onOpen={place.go}
                onTime={(at, dragged) =>
                  onAsk({ kind: 'time', index: at, ending: dragged !== null, dragged })
                }
              />
            </section>
          ) : (
            <div data-testid="stages-list" {...stylex.props(styles.list)}>
              {stages.map((one, at) => (
                <Row
                  key={one.id}
                  stage={one}
                  last={at === stages.length - 1}
                  unsaved={edits.has(one.id)}
                  onOpen={() => place.go(one.id)}
                />
              ))}
            </div>
          )}
        </>
      )}
      <button type="button" onClick={() => place.go(CHANGES)} {...stylex.props(styles.changes)}>
        {m.settings_changes()}
        <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron, styles.end)} />
      </button>
      {edits.size > 0 && (
        <FolioFoot acting label={m.settings_unsavedMark()}>
          <Unsaved work={work} wide />
        </FolioFoot>
      )}
      <FolioRise
        open={place.at !== ''}
        title={open === CHANGES ? m.settings_changes() : (stage?.name ?? '')}
        note={stage === undefined ? undefined : STANDING_WORDS[stage.standing]()}
        onClose={place.shut}
        footActing
        foot={stage !== undefined && edits.size > 0 && <Unsaved work={work} wide />}
      >
        {open === CHANGES ? (
          <StageChanges batchId={batch.id} />
        ) : (
          stage !== undefined && (
            <>
              <div {...stylex.props(styles.crumb)}>
                {m.stages_place({ at: index + 1, count: stages.length })}
              </div>
              {stage.at !== null && <StageRuler hand stages={stages} hot={index} />}
              <StageFacts work={work} index={index} onAsk={onAsk} />
              <EnterKey
                work={work}
                index={index}
                onAsk={onAsk}
                className={stylex.props(styles.enter).className}
              />
              <StageActs work={work} stage={stage} />
              <div {...stylex.props(styles.about)}>
                <StageFields work={work} stage={stage} onAsk={onAsk} />
              </div>
              <Follower batchId={batch.id} stage={stage} shown={{ kind: 'card' }} />
              <div {...stylex.props(styles.menu)}>
                <StageMenu work={work} index={index} onAsk={onAsk} />
              </div>
            </>
          )
        )}
      </FolioRise>
      <FolioRise open={adding} title={m.stages_add()} onClose={() => setAdding(false)}>
        {adding && (
          <AddStage work={work} wide onAdded={() => {}} onClose={() => setAdding(false)} />
        )}
      </FolioRise>
    </FolioSheet>
  )
}
