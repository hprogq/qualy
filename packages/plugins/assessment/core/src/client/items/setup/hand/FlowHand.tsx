import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpIcon, CheckIcon, ChevronRightIcon, MenuIcon, PlusIcon } from 'lucide-react'
import { FolioRise } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { useOrder } from '@qualy/ui/use-order'
import { MAX_STAGES_PER_ROUTE } from '../../../../api/limits.ts'
import { stagesOn } from '../../editor/draft/writing.ts'
import { problemWords } from '../../editor/words.ts'
import { NoFlow, StrandedLine } from '../flow/FlowPage.tsx'
import { useSteps, wayWords } from '../flow/use-steps.ts'
import { StepRule } from '../flow/FlowWay.tsx'
import { StepForm } from '../flow/StepForm.tsx'
import { type Chain, stepNamed } from '../flow/steps.ts'
import type { Setup } from '../setup.ts'
import { TextKey } from './parts.tsx'
import * as m from '#messages'

// Who reviews a claim, in the hand: the two ways one under the other, a step
// opened from below to be set, and their order changed in a mode of its own.

const LINE = `color-mix(in oklab, ${tokens.foreground} 11%, ${tokens.background})`

const styles = stylex.create({
  way: {
    paddingBlock: '20px 26px',
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  head: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    marginBlockEnd: 6,
  },
  title: { margin: 0, flexGrow: 1, fontSize: 17, lineHeight: '26px', fontWeight: 600 },
  count: { marginInlineStart: 8, fontWeight: 500, color: tokens.mutedForeground },
  stranded: { paddingInline: layout.pageGutter, paddingBlockEnd: 8 },
  steps: { position: 'relative' },
  slot: { position: 'relative' },
  carried: { zIndex: 5 },
  stop: {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 54,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 8,
    paddingInline: layout.pageGutter,
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 15,
    lineHeight: '22px',
    textAlign: 'start',
    color: tokens.surfaceMutedForeground,
    backgroundColor: 'transparent',
    outline: 'none',
  },
  step: { minHeight: 74, alignItems: 'flex-start', paddingBlock: 11 },
  // the line goes on under the stations, from the middle of one to the next
  rail: {
    position: 'absolute',
    insetInlineStart: `calc(${layout.pageGutter} + 15px)`,
    insetBlock: 0,
    width: 2,
    backgroundColor: LINE,
  },
  railFrom: { insetBlockStart: '50%' },
  railTo: { insetBlockEnd: '50%' },
  held: {
    borderRadius: 14,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 18px 36px -12px rgb(0 0 0 / 0.3)`,
  },
  // a station covers the line it stands on
  node: {
    position: 'relative',
    zIndex: 1,
    display: 'grid',
    width: 32,
    height: 32,
    boxSizing: 'border-box',
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    fontSize: 14,
    lineHeight: 1,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
    backgroundColor: tokens.background,
    outlineWidth: 5,
    outlineStyle: 'solid',
    outlineColor: tokens.background,
  },
  nodeFrom: { color: tokens.surfaceMutedForeground, backgroundColor: tokens.surfaceMuted },
  nodeStep: {
    boxShadow: `inset 0 0 0 2.5px color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  nodeCounts: { color: marks.settled, boxShadow: `inset 0 0 0 3.5px ${marks.settled}` },
  nodeSettles: { boxShadow: `inset 0 0 0 3px ${tokens.foreground}` },
  nodeMore: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)`,
  },
  glyph: { width: 15, height: 15, strokeWidth: 2.4 },
  words: { minWidth: 0, flexGrow: 1 },
  name: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
    color: tokens.foreground,
  },
  word: { minWidth: 0, overflowWrap: 'anywhere' },
  unnamed: { fontWeight: 500, color: tokens.mutedForeground },
  tag: {
    flexShrink: 0,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12.5,
    lineHeight: '21px',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  rule: { display: 'block', fontSize: 14, lineHeight: '21px', color: tokens.mutedForeground },
  wrong: { display: 'block', fontSize: 14, lineHeight: '21px', color: tokens.danger },
  lack: {
    position: 'relative',
    zIndex: 1,
    display: 'inline-flex',
    height: 34,
    alignItems: 'center',
    gap: 3,
    marginBlockStart: -2,
    marginBlockEnd: 10,
    marginInlineStart: `calc(${layout.pageGutter} + 46px)`,
    paddingInline: '12px 8px',
    borderWidth: 0,
    borderRadius: 9,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 500,
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${marks.due} 16%, transparent)`,
  },
  lackSign: { width: 14, height: 14 },
  goes: {
    width: 17,
    height: 17,
    flexShrink: 0,
    alignSelf: 'center',
    color: tokens.mutedForeground,
  },
  grip: {
    display: 'grid',
    width: 44,
    height: 52,
    flexShrink: 0,
    placeItems: 'center',
    marginInlineEnd: -12,
    color: tokens.mutedForeground,
    touchAction: 'none',
  },
  gripSign: { width: 20, height: 20 },
  adds: {
    fontSize: 16,
    fontWeight: 600,
    color: tokens.foreground,
    opacity: { default: 1, ':disabled': 0.45 },
  },
  addsSays: {
    display: 'block',
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  due: { color: tokens.warningForeground },
})

export function FlowHand({ setup }: { setup: Setup }) {
  const { question, options } = setup
  const { draft } = question
  const steps = useSteps(setup)
  const [opened, setOpened] = useState<string | null>(null)
  const shown = useLingering(opened)
  const step = shown === null ? undefined : steps.stepOf(shown)
  if (draft.mode !== 'review') return <NoFlow setup={setup} />
  const shut = () => {
    if (opened !== null) steps.tidy(opened)
    setOpened(null)
  }
  const chains: readonly Chain[] =
    draft.participant || !draft.administrative ? ['normal', 'escalation'] : ['escalation']
  return (
    <div data-testid="flow-hand">
      {chains.map((chain) => (
        <WayHand
          key={chain}
          chain={chain}
          setup={setup}
          steps={steps}
          onOpen={setOpened}
          onStart={(at) => setOpened(steps.start(chain, at))}
        />
      ))}
      {step !== undefined && (
        <FolioRise short open={opened !== null} title={stepNamed(step)} onClose={shut}>
          <StepForm
            step={step}
            options={options}
            last={step.chain === 'escalation' && steps.isLast(step)}
            onChange={steps.change}
            onRemove={() => {
              setOpened(null)
              question.removeStage(step.key)
            }}
            onAbove={() => {
              const at = steps.placeOf(step)
              steps.tidy(step.key)
              setOpened(steps.start(step.chain, at))
            }}
          />
        </FolioRise>
      )}
    </div>
  )
}

function WayHand({
  chain,
  setup,
  steps,
  onOpen,
  onStart,
}: {
  chain: Chain
  setup: Setup
  steps: ReturnType<typeof useSteps>
  onOpen: (key: string) => void
  /** begins a new one at a place in the way */
  onStart: (at: number) => void
}) {
  const { question, options, staffing, ask, readOnly } = setup
  const own = stagesOn(question.draft, chain)
  const { name, from, to, owes, must } = wayWords(question, chain)
  const [sorting, setSorting] = useState(false)
  const order = useOrder((key, at) => {
    const step = steps.stepOf(key)
    if (step !== undefined) steps.move(step, at)
  })
  const full = own.length >= MAX_STAGES_PER_ROUTE
  const sorts = sorting && own.length > 1
  return (
    <section
      aria-label={name}
      data-testid={`way-${chain}`}
      data-enters=""
      {...stylex.props(styles.way)}
    >
      <header {...stylex.props(styles.head)}>
        <h2 {...stylex.props(styles.title)}>
          {name}
          {own.length > 0 && <span {...stylex.props(styles.count)}>{own.length}</span>}
        </h2>
        {!readOnly && own.length > 1 && (
          <TextKey onClick={() => setSorting(!sorting)}>
            {sorts ? m.items_done() : m.setup_sort()}
          </TextKey>
        )}
      </header>
      {staffing.stranded[chain] !== null && (
        <div {...stylex.props(styles.stranded)}>
          <StrandedLine setup={setup} chain={chain} />
        </div>
      )}
      <div {...stylex.props(styles.stop)}>
        <span aria-hidden {...stylex.props(styles.rail, styles.railFrom)} />
        <span aria-hidden {...stylex.props(styles.node, styles.nodeFrom)}>
          <ArrowUpIcon {...stylex.props(styles.glyph)} />
        </span>
        <span {...stylex.props(styles.words)}>{from}</span>
      </div>
      <div {...stylex.props(styles.steps)}>
        {own.map((step, at) => {
          const held = order.held === step.key
          const problem = steps.problemOf(step)
          const said =
            problem !== undefined && !/-(unnamed|unset)$/.test(problem.code)
              ? problemWords(problem)
              : null
          const vacant = said === null ? staffing.vacantAt(step) : null
          const level = options.orgTypes.find(({ id }) => id === step.nodeTypeId)?.name
          return (
            <div
              key={step.key}
              ref={order.seat(step.key)}
              data-testid="flow-step"
              data-step={step.key}
              {...stylex.props(styles.slot, held && styles.carried)}
            >
              <div {...stylex.props(held && styles.held)}>
                {!held && <span aria-hidden {...stylex.props(styles.rail)} />}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  disabled={sorts}
                  onClick={() => onOpen(step.key)}
                  {...stylex.props(styles.stop, styles.step)}
                >
                  <span aria-hidden {...stylex.props(styles.node, styles.nodeStep)}>
                    {at + 1}
                  </span>
                  <span {...stylex.props(styles.words)}>
                    <span {...stylex.props(styles.name)}>
                      <span
                        {...stylex.props(styles.word, step.label.trim() === '' && styles.unnamed)}
                      >
                        {stepNamed(step)}
                      </span>
                      {chain === 'escalation' && step.participation === 'all' && (
                        <span {...stylex.props(styles.tag)}>{m.question_together()}</span>
                      )}
                    </span>
                    <span {...stylex.props(styles.rule)}>
                      <StepRule step={step} options={options} />
                    </span>
                    {said !== null && <span {...stylex.props(styles.wrong)}>{said}</span>}
                  </span>
                  {sorts ? (
                    <span
                      aria-hidden
                      onPointerDown={(event) => order.take(event, step.key)}
                      {...stylex.props(styles.grip)}
                    >
                      <MenuIcon {...stylex.props(styles.gripSign)} />
                    </span>
                  ) : (
                    <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
                  )}
                </button>
                {vacant !== null && !sorts && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => ask({ kind: 'vacant', step: vacant })}
                    {...stylex.props(styles.lack)}
                  >
                    {m.question_lacks({
                      count: vacant.vacant.length,
                      level: level ?? m.paper_units(),
                    })}
                    <ChevronRightIcon aria-hidden {...stylex.props(styles.lackSign)} />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {!readOnly && !sorts && (
        <button
          type="button"
          data-testid={`step-add-${chain}`}
          disabled={full}
          onClick={() => onStart(own.length)}
          {...stylex.props(styles.stop, styles.adds)}
        >
          <span aria-hidden {...stylex.props(styles.rail)} />
          <span aria-hidden {...stylex.props(styles.node, styles.nodeMore)}>
            <PlusIcon {...stylex.props(styles.glyph)} />
          </span>
          <span {...stylex.props(styles.words)}>
            {full ? m.setup_stepsMost({ count: MAX_STAGES_PER_ROUTE }) : m.setup_stepAdd()}
            {own.length === 0 && (
              <span {...stylex.props(styles.addsSays, must && styles.due)}>{owes}</span>
            )}
          </span>
        </button>
      )}
      <div {...stylex.props(styles.stop)}>
        <span aria-hidden {...stylex.props(styles.rail, styles.railTo)} />
        <span
          aria-hidden
          {...stylex.props(
            styles.node,
            chain === 'normal' ? styles.nodeCounts : styles.nodeSettles,
          )}
        >
          <CheckIcon {...stylex.props(styles.glyph)} />
        </span>
        <span {...stylex.props(styles.words)}>{to}</span>
      </div>
    </section>
  )
}
