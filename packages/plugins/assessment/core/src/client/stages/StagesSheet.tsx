import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  FolioAside,
  FolioBody,
  FolioFoot,
  FolioHead,
  FolioSheet,
  FolioSplit,
} from '@qualy/ui/folio'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useNow } from '../batch/use-now.ts'
import { spanWord } from '../claims/words.ts'
import { AddStage } from './AddStage.tsx'
import type { Ask } from './asks.ts'
import { Follower } from './Followers.tsx'
import { NoStages } from './NoStages.tsx'
import { Openings } from './Openings.tsx'
import type { StageStanding } from './plan.ts'
import { PlanChart } from './PlanChart.tsx'
import { StageActs } from './StageActs.tsx'
import { StageChanges } from './StageChanges.tsx'
import { StageDot } from './StageDot.tsx'
import { StageFacts } from './StageFacts.tsx'
import { StageFields } from './StageFields.tsx'
import { StageMenu } from './StageMenu.tsx'
import { StageRuler } from './StageRuler.tsx'
import { Unsaved } from './Unsaved.tsx'
import { CHANGES, type StagesPlace } from './use-stages-place.ts'
import type { Stages } from './use-stages.ts'
import { STANDING_WORDS, useStageTimes } from './words.ts'
import { usePlanChart } from './use-plan-chart.ts'
import * as m from '#messages'

const styles = stylex.create({
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 18,
    rowGap: 2,
    minHeight: 28,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  count: { display: 'inline-flex', alignItems: 'center', gap: 7 },
  many: { fontWeight: 600, color: tokens.foreground },
  until: { marginInlineStart: 'auto' },
  left: { marginInlineStart: 8, color: tokens.mutedForeground },
  glyph: { width: 15, height: 15 },
  add: { padding: '16px 18px 18px' },
  body: { isolation: 'isolate', paddingBlock: 0 },
  changes: { paddingInline: 28, paddingBlockEnd: 32 },
  standing: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  acts: { paddingBlock: '6px 24px', paddingInline: '28px 24px' },
  aside: { width: 336, paddingInline: '24px 28px' },
  follower: { marginBlockStart: 18 },
  // under the bar of its stage, as long as it is
  at: (from: string, wide: string) => ({ left: from, width: wide }),
})

const ORDER: readonly StageStanding[] = ['over', 'now', 'later', 'undated']

/** the key that adds a stage, and what it asks beside it */
export function AddKey({ work, onAdded }: { work: Stages; onAdded: (index: number) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button>
          <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
          {m.stages_add()}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={m.stages_add()}
        align="end"
        width={348}
        fitViewport
        xstyle={styles.add}
      >
        <AddStage work={work} onAdded={onAdded} onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

/** all of the stages: how far the round has got, the chart and what is open in each */
function AllStages({
  work,
  place,
  onAsk,
}: {
  work: Stages
  place: StagesPlace
  onAsk: (ask: Ask) => void
}) {
  const { stages, shape, may } = work
  const { until } = useStageTimes()
  const now = useNow()
  const chart = usePlanChart(work, false)
  const current = stages[shape.now]
  const next = shape.now === -1 ? undefined : stages[shape.now + 1]
  const counts = ORDER.flatMap((standing) => {
    const many = stages.filter((stage) => stage.standing === standing).length
    return many === 0 ? [] : [{ standing, many }]
  })
  return (
    <FolioSheet label={m.stages_all()}>
      <FolioHead
        page={m.phase_tab()}
        title={m.stages_all()}
        contentsLabel={m.stages_choose()}
        ruled
        tools={
          may && (
            <>
              {next !== undefined && (
                <>
                  <Button
                    variant="outline"
                    onClick={() =>
                      onAsk({ kind: 'time', index: shape.now + 1, ending: true, dragged: null })
                    }
                  >
                    {next.at === null ? m.stages_setEnd() : m.stages_changeEnd()}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => onAsk({ kind: 'enter', index: shape.now + 1 })}
                  >
                    {m.stages_enterNext()}
                  </Button>
                </>
              )}
              <AddKey
                work={work}
                onAdded={() => {
                  // it is looked at among the others first, where it now stands
                }}
              />
            </>
          )
        }
      >
        {stages.length > 0 && (
          <div {...stylex.props(styles.line)}>
            {counts.map(({ standing, many }) => (
              <span key={standing} {...stylex.props(styles.count)}>
                <StageDot standing={standing} silent />
                {STANDING_WORDS[standing]()}
                <span {...stylex.props(styles.many)}>{many}</span>
              </span>
            ))}
            {current?.until != null && (
              <span data-testid="stages-until" {...stylex.props(styles.until)}>
                {m.stages_endsAt({ name: current.name, at: until(current.until) })}
                <span {...stylex.props(styles.left)}>
                  {m.claims_timeLeft({ left: spanWord(Math.max(0, current.until - now)) })}
                </span>
              </span>
            )}
          </div>
        )}
      </FolioHead>
      <FolioBody xstyle={styles.body} data-testid="stages-body">
        {stages.length === 0 ? (
          <NoStages work={work} />
        ) : (
          <>
            <PlanChart
              work={work}
              state={chart}
              onOpen={place.go}
              onTime={(index, dragged) =>
                onAsk({ kind: 'time', index, ending: dragged !== null, dragged })
              }
            />
            <Openings work={work} onOpen={place.go} />
          </>
        )}
      </FolioBody>
      <SaveFoot work={work} />
    </FolioSheet>
  )
}

/** the key that enters a stage, or leaves it for the next */
export function EnterKey({
  work,
  index,
  onAsk,
  className,
}: {
  work: Stages
  index: number
  onAsk: (ask: Ask) => void
  className?: string | undefined
}) {
  const { stages, shape, may, batch } = work
  // the first one is entered from nowhere, where the round has not begun
  const next = shape.now === -1 && batch.status === 'archived' ? -1 : shape.ahead
  if (!may || stages[next] === undefined) return null
  if (index === next)
    return (
      <Button
        variant="outline"
        onClick={() => onAsk({ kind: 'enter', index })}
        className={className}
      >
        {m.stages_enterNow()}
      </Button>
    )
  return index === shape.now ? (
    <Button
      variant="outline"
      onClick={() => onAsk({ kind: 'enter', index: next })}
      className={className}
    >
      {m.stages_enterNext()}
    </Button>
  ) : null
}

/** one stage by itself: where it stands, when it runs, what it opens and to whom */
function OneStage({
  work,
  place,
  onAsk,
}: {
  work: Stages
  place: StagesPlace
  onAsk: (ask: Ask) => void
}) {
  const { stages, batch } = work
  const { index } = place
  const stage = stages[index]!
  return (
    <FolioSheet label={stage.name}>
      <FolioHead
        page={m.phase_tab()}
        crumb={m.stages_place({ at: index + 1, count: stages.length })}
        title={stage.name}
        note={
          <span {...stylex.props(styles.standing)}>
            <StageDot standing={stage.standing} silent />
            {STANDING_WORDS[stage.standing]()}
          </span>
        }
        contentsLabel={m.stages_choose()}
        ruled
        tools={
          <>
            <EnterKey work={work} index={index} onAsk={onAsk} />
            <StageMenu work={work} index={index} onAsk={onAsk} />
          </>
        }
      >
        {stage.at !== null && <StageRuler stages={stages} hot={index} onOpen={place.go} />}
        <StageFacts work={work} index={index} onAsk={onAsk} />
      </FolioHead>
      <FolioSplit>
        <FolioBody xstyle={styles.acts} data-testid="stage-acts">
          <StageActs work={work} stage={stage} />
        </FolioBody>
        <FolioAside label={m.stages_about()} xstyle={styles.aside}>
          <StageFields work={work} stage={stage} onAsk={onAsk} />
          <div {...stylex.props(styles.follower)}>
            <Follower batchId={batch.id} stage={stage} shown={{ kind: 'card' }} />
          </div>
        </FolioAside>
      </FolioSplit>
      <SaveFoot work={work} />
    </FolioSheet>
  )
}

function SaveFoot({ work }: { work: Stages }): ReactNode {
  return (
    work.edits.size > 0 && (
      <FolioFoot acting label={m.settings_unsavedMark()}>
        <Unsaved work={work} />
      </FolioFoot>
    )
  )
}

/** the sheet beside the contents, by what is open */
export function StagesSheet(props: {
  work: Stages
  place: StagesPlace
  onAsk: (ask: Ask) => void
}) {
  const { work, place } = props
  if (place.at === CHANGES)
    return (
      <FolioSheet label={m.settings_changes()}>
        <FolioHead
          page={m.phase_tab()}
          title={m.settings_changes()}
          contentsLabel={m.stages_choose()}
          ruled
        />
        <FolioBody xstyle={styles.changes}>
          <StageChanges batchId={work.batch.id} />
        </FolioBody>
        <SaveFoot work={work} />
      </FolioSheet>
    )
  return place.index === -1 ? <AllStages {...props} /> : <OneStage {...props} />
}
