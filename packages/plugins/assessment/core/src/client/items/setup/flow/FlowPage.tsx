import { type MouseEvent, useEffect } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CircleCheckIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { useOrder } from '@qualy/ui/use-order'
import { useFinePointer } from '../../../review/pointer.ts'
import { stagesOn } from '../../editor/draft/writing.ts'
import type { Stranded } from '../../question/staffing-reads.ts'
import { Lack } from '../../question/WayPart.tsx'
import { PageRoom } from '../PageRoom.tsx'
import { PressPop } from '../PressPop.tsx'
import type { Setup } from '../setup.ts'
import { setupPage } from '../shape.stylex.ts'
import { pressedAt, useOpened } from '../use-at.ts'
import { FlowWay } from './FlowWay.tsx'
import { StepForm } from './StepForm.tsx'
import { type Chain, stepNamed } from './steps.ts'
import { useSteps, wayWords } from './use-steps.ts'
import * as m from '#messages'

// Who reviews a claim: the way it goes once it is handed in, and beside it
// the way it goes once more after an appeal. Who that is for one participant
// is seen in the sheet beside the page.

const styles = stylex.create({
  ways: {
    display: { default: 'grid', [breakpoints.phone]: 'block' },
    minHeight: { default: '100%', [breakpoints.phone]: 0 },
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  },
  single: { gridTemplateColumns: 'minmax(0, 720px)' },
  way: { minWidth: 0 },
  second: {
    borderInlineStartWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    borderBlockStartWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  stranded: {
    display: 'block',
    paddingInline: { default: 28, [setupPage.hand]: 18 },
    marginBlockEnd: -14,
    paddingBlockStart: 18,
  },
})

/** nobody reviews what is filed: there is no way to set up */
export function NoFlow({ setup }: { setup: Setup }) {
  const { question, readOnly } = setup
  const direct = question.draft.mode === 'direct'
  const settled = question.item !== null && question.item.status !== 'draft'
  return (
    <Nothing
      fills
      headingLevel={2}
      icon={CircleCheckIcon}
      title={direct ? m.setup_noFlowDirect() : m.setup_noFlowAutomatic()}
      {...(readOnly || (!direct && settled) ? {} : { says: m.setup_noFlowSays() })}
    >
      {!readOnly && (direct || !settled) && (
        <Button variant="outline" onClick={() => question.setMode('review')}>
          {m.setup_toReview()}
        </Button>
      )}
    </Nothing>
  )
}

/** the people a way finds nobody for, and the window that names them */
export function StrandedLine({ setup, chain }: { setup: Setup; chain: Chain }) {
  const { staffing, ask, question } = setup
  const stranded: Stranded | null = staffing.stranded[chain]
  if (stranded === null) return null
  return (
    <Lack
      onOpen={() =>
        ask({
          kind: 'stranded',
          route: chain,
          of: { title: question.draft.title, levels: stranded.levels },
        })
      }
    >
      {(chain === 'normal' ? m.question_cannotSubmit : m.question_cannotAppeal)({
        count: stranded.people,
      })}
    </Lack>
  )
}

export function FlowPage({ setup }: { setup: Setup }) {
  const { question, options, staffing, ask, readOnly } = setup
  const { draft } = question
  const steps = useSteps(setup)
  const { opened, shut, turn, openAt } = useOpened<string>()
  const { tidy } = steps
  const open = opened?.of ?? null
  useEffect(() => (open === null ? undefined : () => tidy(open)), [open, tidy])
  const move = (key: string, to: number) => {
    const step = steps.stepOf(key)
    if (step !== undefined) steps.move(step, to)
  }
  const orders = { normal: useOrder(move), escalation: useOrder(move) }
  const shown = useLingering(opened)
  const step = shown === null ? undefined : steps.stepOf(shown.of)
  // where nothing can be hovered there is no sign between two steps either
  const hovers = useFinePointer()
  if (draft.mode !== 'review') return <NoFlow setup={setup} />
  const chains: readonly Chain[] =
    draft.participant || !draft.administrative ? ['normal', 'escalation'] : ['escalation']
  const insert = (event: MouseEvent<HTMLElement>, chain: Chain, at: number) =>
    openAt(pressedAt(event), steps.start(chain, at))
  return (
    <PageRoom xstyle={[styles.ways, chains.length === 1 && styles.single]}>
      {chains.map((chain, index) => (
        <div key={chain} {...stylex.props(styles.way, index > 0 && styles.second)}>
          {staffing.stranded[chain] !== null && (
            <div {...stylex.props(styles.stranded)}>
              <StrandedLine setup={setup} chain={chain} />
            </div>
          )}
          <FlowWay
            chain={chain}
            {...wayWords(question, chain)}
            steps={stagesOn(draft, chain)}
            options={options}
            opened={open}
            order={orders[chain]}
            problemOf={steps.problemOf}
            vacantAt={staffing.vacantAt}
            readOnly={readOnly}
            acts={{
              onOpen: (event, key) => turn(event, key, (was) => was === key),
              onInsert: (event, at) => insert(event, chain, at),
              onVacant: (vacant) => ask({ kind: 'vacant', step: vacant }),
            }}
          />
        </div>
      ))}
      {shown !== null && step !== undefined && (
        <PressPop
          key={shown.of}
          open={opened !== null}
          at={shown.at}
          width={380}
          label={stepNamed(step)}
          onShut={shut}
        >
          <StepForm
            step={step}
            options={options}
            last={step.chain === 'escalation' && steps.isLast(step)}
            onChange={steps.change}
            onRemove={() => {
              shut()
              question.removeStage(step.key)
            }}
            {...(hovers
              ? {}
              : {
                  onAbove: () => openAt(shown.at, steps.start(step.chain, steps.placeOf(step))),
                })}
          />
        </PressPop>
      )}
    </PageRoom>
  )
}
