import type { MouseEvent, ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpIcon, CheckIcon, GripVerticalIcon, PlusIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Order } from '@qualy/ui/use-order'
import { MAX_STAGES_PER_ROUTE } from '../../../../api/limits.ts'
import type { EditorProblem } from '../../editor/draft/problem.ts'
import type { StageDraft } from '../../editor/draft/shape.ts'
import { problemWords } from '../../editor/words.ts'
import type { ItemOptions } from '../../options.ts'
import type { VacantStep } from '../../paper/dto.ts'
import { setupPage } from '../shape.stylex.ts'
import { askedOf, type Chain, stepNamed } from './steps.ts'
import * as m from '#messages'

// One way a claim goes through review, from where it comes to what comes of
// it: a line with a station for every step.

/** the middle of a station, and half of it with some room around */
const RAIL = 29
const CLEAR = 21
const LINE = `color-mix(in oklab, ${tokens.foreground} 11%, ${tokens.surface})`

const styles = stylex.create({
  way: {
    minWidth: 0,
    paddingBlock: '26px 40px',
    paddingInline: { default: 14, [setupPage.narrow]: '14px 8px' },
  },
  heading: {
    margin: 0,
    paddingBlockEnd: 14,
    paddingInline: 14,
    fontSize: 17,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.008em',
  },
  count: {
    marginInlineStart: 8,
    fontWeight: 500,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  steps: { position: 'relative' },
  slot: { position: 'relative' },
  carried: { zIndex: 5 },
  // every station draws its own half of the line to the next
  stop: {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: 52,
    alignItems: 'center',
    paddingInlineStart: 14,
    '::before': {
      content: '""',
      position: 'absolute',
      insetInlineStart: RAIL,
      insetBlockStart: 0,
      insetBlockEnd: `calc(50% + ${String(CLEAR)}px)`,
      width: 2,
      backgroundColor: LINE,
    },
    '::after': {
      content: '""',
      position: 'absolute',
      insetInlineStart: RAIL,
      insetBlockStart: `calc(50% + ${String(CLEAR)}px)`,
      insetBlockEnd: 0,
      width: 2,
      backgroundColor: LINE,
    },
  },
  first: { '::before': { display: 'none' } },
  last: { '::after': { display: 'none' } },
  step: { height: 74 },
  held: {
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 18px 36px -12px rgb(0 0 0 / 0.3)`,
    '::before': { opacity: 0 },
    '::after': { opacity: 0 },
  },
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
    pointerEvents: 'none',
  },
  nodeFrom: { color: tokens.surfaceMutedForeground, backgroundColor: tokens.surfaceMuted },
  nodeStep: {
    boxShadow: {
      default: `inset 0 0 0 2.5px color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
      [stylex.when.ancestor(':hover')]: `inset 0 0 0 2.5px ${tokens.foreground}`,
    },
    transitionProperty: 'box-shadow',
    transitionDuration: '150ms',
  },
  nodeOpen: { boxShadow: `inset 0 0 0 2.5px ${tokens.foreground}` },
  nodeCounts: { color: marks.settled, boxShadow: `inset 0 0 0 3.5px ${marks.settled}` },
  nodeSettles: { boxShadow: `inset 0 0 0 3px ${tokens.foreground}` },
  nodeMore: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)`,
      [stylex.when.ancestor(':hover')]: tokens.foreground,
    },
    transitionProperty: 'border-color',
    transitionDuration: '150ms',
  },
  glyph: { width: 15, height: 15, strokeWidth: 2.4 },
  tick: { width: 15, height: 15, strokeWidth: 3 },
  words: {
    minWidth: 0,
    flexGrow: 1,
    marginInlineStart: { default: 18, [setupPage.hand]: 14 },
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
  },
  opens: {
    display: 'flex',
    alignSelf: 'stretch',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 1,
    padding: 0,
    borderWidth: 0,
    fontFamily: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    cursor: { default: 'pointer', ':disabled': 'default' },
    // the whole of the station is what is pressed
    '::after': {
      content: '""',
      position: 'absolute',
      insetBlock: 3,
      insetInline: 0,
      borderRadius: 12,
      backgroundColor: 'transparent',
      transitionProperty: 'background-color',
      transitionDuration: '150ms',
    },
  },
  opensHover: {
    '::after': {
      backgroundColor: {
        default: 'transparent',
        ':hover': `color-mix(in oklab, ${tokens.foreground} 3%, transparent)`,
      },
      boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    },
  },
  opened: {
    '::after': { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 4.5%, transparent)` },
  },
  name: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 9,
    fontSize: { default: 15.5, [setupPage.hand]: 14.5 },
    lineHeight: '24px',
    fontWeight: 600,
    letterSpacing: '-0.004em',
    color: tokens.foreground,
  },
  word: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  unnamed: { fontWeight: 500, color: tokens.mutedForeground },
  tag: {
    flexShrink: 0,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 500,
    letterSpacing: 0,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  rule: {
    overflow: 'hidden',
    fontSize: 13.5,
    lineHeight: '21px',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  roles: { fontWeight: 500, color: tokens.foreground },
  due: { color: tokens.warningForeground },
  wrong: { color: tokens.danger },
  lack: {
    position: { default: 'relative', [setupPage.single]: 'absolute' },
    zIndex: 2,
    insetBlockStart: { default: 'auto', [setupPage.single]: 9 },
    insetInlineEnd: { default: 'auto', [setupPage.single]: 6 },
    height: { default: 30, [setupPage.single]: 24 },
    flexShrink: 0,
    marginInlineEnd: { default: 6, [setupPage.single]: 0 },
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
    backgroundColor: 'transparent',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.warningForeground} 35%, transparent)`,
      ':hover': 'currentColor',
    },
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  said: { textDecorationLine: 'none', cursor: 'default' },
  grip: {
    position: 'absolute',
    zIndex: 2,
    insetBlock: 0,
    insetInlineStart: 0,
    display: 'grid',
    width: 14,
    placeItems: 'center',
    color: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      '@media (hover: none)': 1,
    },
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
    cursor: 'grab',
    touchAction: 'none',
  },
  gripSign: { width: 14, height: 14 },
  // between two stations: a sign that something can be put there
  insert: {
    position: 'absolute',
    zIndex: 3,
    insetBlockStart: -11,
    insetInline: 0,
    height: 22,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outline: 'none',
    cursor: 'pointer',
  },
  insertSign: {
    position: 'absolute',
    insetInlineStart: 19,
    insetBlockStart: 0,
    display: 'grid',
    width: 22,
    height: 22,
    placeItems: 'center',
    borderRadius: '50%',
    color: tokens.background,
    backgroundColor: tokens.foreground,
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-visible')]: 1,
    },
    transform: {
      default: 'scale(0.6)',
      [stylex.when.ancestor(':hover')]: 'none',
      [stylex.when.ancestor(':focus-visible')]: 'none',
    },
    transitionProperty: 'opacity, transform',
    transitionDuration: '150ms',
  },
  insertGlyph: { width: 13, height: 13, strokeWidth: 2.6 },
  adds: {
    borderWidth: 0,
    fontFamily: 'inherit',
    textAlign: 'start',
    color: {
      default: tokens.surfaceMutedForeground,
      ':hover:not(:disabled)': tokens.foreground,
      ':disabled': tokens.mutedForeground,
    },
    backgroundColor: 'transparent',
    outline: 'none',
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  addsWords: { color: 'inherit', fontWeight: 500 },
  addsSays: {
    display: { default: 'inline', [setupPage.single]: 'block' },
    marginInlineStart: { default: 14, [setupPage.single]: 0 },
    fontSize: { default: 13.5, [setupPage.single]: 13 },
    lineHeight: { default: null, [setupPage.single]: '18px' },
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
})

/** who takes a step: where they are looked for, and by which roles */
export function StepRule({ step, options }: { step: StageDraft; options: ItemOptions }) {
  const listed = useList()
  const asked = askedOf(step, options)
  if (asked === null) return <span {...stylex.props(styles.due)}>{m.question_stepNobody()}</span>
  return (
    <>
      {asked.where}
      <span {...stylex.props(styles.roles)}>{listed(asked.roles)}</span>
    </>
  )
}

export interface WayActs {
  /** opens what a step is set to where it was pressed */
  readonly onOpen: (event: MouseEvent<HTMLElement>, key: string) => void
  /** puts a new one at a place in the way */
  readonly onInsert: (event: MouseEvent<HTMLElement>, at: number) => void
  readonly onVacant: (step: VacantStep) => void
}

export function FlowWay({
  chain,
  name,
  steps,
  options,
  from,
  to,
  owes,
  must,
  opened,
  order,
  problemOf,
  vacantAt,
  readOnly,
  acts: { onOpen, onInsert, onVacant },
}: {
  chain: Chain
  name: string
  steps: readonly StageDraft[]
  options: ItemOptions
  /** where a claim comes from, and what comes of it */
  from: string
  to: string
  /** what is said while there is no step */
  owes: ReactNode
  /** a question is not whole without one */
  must: boolean
  opened: string | null
  order: Order
  problemOf: (step: StageDraft) => EditorProblem | undefined
  vacantAt: (step: StageDraft) => VacantStep | null
  readOnly: boolean
  acts: WayActs
}) {
  const full = steps.length >= MAX_STAGES_PER_ROUTE
  return (
    <section aria-label={name} data-testid={`way-${chain}`} {...stylex.props(styles.way)}>
      <h2 data-enters="" {...stylex.props(styles.heading)}>
        {name}
        {steps.length > 0 && <span {...stylex.props(styles.count)}>{steps.length}</span>}
      </h2>
      <div data-enters="" {...stylex.props(styles.stop, styles.first)}>
        <span aria-hidden {...stylex.props(styles.node, styles.nodeFrom)}>
          <ArrowUpIcon {...stylex.props(styles.glyph)} />
        </span>
        <span {...stylex.props(styles.words)}>{from}</span>
      </div>
      <div {...stylex.props(styles.steps)}>
        {steps.map((step, at) => {
          const held = order.held === step.key
          const open = opened === step.key
          const problem = problemOf(step)
          const vacant = vacantAt(step)
          const level = options.orgTypes.find(({ id }) => id === step.nodeTypeId)?.name
          const said =
            problem !== undefined && !/-(unnamed|unset)$/.test(problem.code)
              ? problemWords(problem)
              : null
          return (
            <div
              key={step.key}
              ref={order.seat(step.key)}
              data-testid="flow-step"
              data-enters=""
              data-step={step.key}
              {...stylex.props(styles.slot, held && styles.carried)}
            >
              <div
                {...stylex.props(
                  stylex.defaultMarker(),
                  styles.stop,
                  styles.step,
                  held && styles.held,
                )}
              >
                {!readOnly && steps.length > 1 && (
                  <span
                    aria-hidden
                    onPointerDown={(event) => order.take(event, step.key)}
                    {...stylex.props(styles.grip)}
                  >
                    <GripVerticalIcon {...stylex.props(styles.gripSign)} />
                  </span>
                )}
                <span
                  aria-hidden
                  {...stylex.props(styles.node, styles.nodeStep, open && styles.nodeOpen)}
                >
                  {at + 1}
                </span>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={open}
                  onClick={(event) => onOpen(event, step.key)}
                  {...stylex.props(
                    styles.words,
                    styles.opens,
                    styles.opensHover,
                    open && styles.opened,
                  )}
                >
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
                </button>
                {said !== null ? (
                  <span
                    data-testid="step-problem"
                    {...stylex.props(
                      styles.lack,
                      styles.said,
                      problem?.tone === 'error' && styles.wrong,
                    )}
                  >
                    {said}
                  </span>
                ) : (
                  vacant !== null && (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => onVacant(vacant)}
                      {...stylex.props(styles.lack)}
                    >
                      {m.question_lacks({
                        count: vacant.vacant.length,
                        level: level ?? m.paper_units(),
                      })}
                    </button>
                  )
                )}
              </div>
              {!readOnly && !full && order.held === null && (
                <button
                  type="button"
                  aria-label={m.setup_stepBefore({ name: stepNamed(step) })}
                  title={m.setup_stepInsert()}
                  onClick={(event) => onInsert(event, at)}
                  {...stylex.props(stylex.defaultMarker(), styles.insert)}
                >
                  <span aria-hidden {...stylex.props(styles.insertSign)}>
                    <PlusIcon {...stylex.props(styles.insertGlyph)} />
                  </span>
                </button>
              )}
            </div>
          )
        })}
      </div>
      {!readOnly && (
        <button
          type="button"
          data-testid={`step-add-${chain}`}
          data-enters=""
          disabled={full}
          onClick={(event) => onInsert(event, steps.length)}
          {...stylex.props(stylex.defaultMarker(), styles.stop, styles.adds)}
        >
          <span aria-hidden {...stylex.props(styles.node, styles.nodeMore)}>
            <PlusIcon {...stylex.props(styles.glyph)} />
          </span>
          <span {...stylex.props(styles.words, styles.addsWords)}>
            {full ? m.setup_stepsMost({ count: MAX_STAGES_PER_ROUTE }) : m.setup_stepAdd()}
            {steps.length === 0 && (
              <span {...stylex.props(styles.addsSays, must && styles.due)}>{owes}</span>
            )}
          </span>
        </button>
      )}
      <div data-enters="" {...stylex.props(styles.stop, styles.last)}>
        <span
          aria-hidden
          {...stylex.props(
            styles.node,
            chain === 'normal' ? styles.nodeCounts : styles.nodeSettles,
          )}
        >
          <CheckIcon {...stylex.props(styles.tick)} />
        </span>
        <span {...stylex.props(styles.words)}>{to}</span>
      </div>
    </section>
  )
}
