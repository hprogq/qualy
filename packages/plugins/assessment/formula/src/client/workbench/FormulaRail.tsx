import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { generated } from '@qualy/ui/generated'
import { RailEntry, RailFold, RailList } from '@qualy/ui/rail'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import {
  ArrowLeftIcon,
  CheckIcon,
  CodeIcon,
  HistoryIcon,
  ListChecksIcon,
  PencilIcon,
  SlidersHorizontalIcon,
  SparkleIcon,
  XIcon,
} from 'lucide-react'
import type { DraftState } from './draft-state.ts'
import { IconKey } from '@qualy/ui/icon-key'
import type { Place } from './place.ts'
import * as m from '#messages'

// A formula's own rail: the way back to the others, what it is called and how
// it stands, and everything there is of it - its code, its examples, what
// became of it, what the assistant proposes, and its parameters, which stand
// listed under their entry. Folded, every entry keeps its name under its icon.

const styles = stylex.create({
  head: { flexShrink: 0, paddingBlockStart: 8 },
  back: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    height: { default: 30, [at.slim]: 52 },
    width: { default: 'auto', [at.slim]: 'calc(100% - 16px)' },
    flexDirection: { default: 'row', [at.slim]: 'column' },
    alignItems: 'center',
    justifyContent: 'center',
    gap: { default: 7, [at.slim]: 5 },
    marginInlineStart: { default: 16, [at.slim]: 8 },
    paddingInline: 7,
    borderRadius: 8,
    fontSize: { default: 13, [at.slim]: 11.5 },
    lineHeight: { default: '20px', [at.slim]: '14px' },
    whiteSpace: 'nowrap',
    textDecoration: 'none',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', [at.slim]: { ':hover': tokens.hoverSurface } },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  backIcon: {
    width: { default: 14, [at.slim]: 18 },
    height: { default: 14, [at.slim]: 18 },
    flexShrink: 0,
  },
  rule: {
    display: { default: 'none', [at.slim]: 'block' },
    height: 1,
    marginBlock: 8,
    marginInline: '19px 19px',
    backgroundColor: tokens.border,
  },
  named: { display: { default: 'block', [at.slim]: 'none' } },
  nameLine: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 2,
    paddingBlockStart: 3,
    paddingInline: '24px 10px',
  },
  name: {
    minWidth: 0,
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    lineHeight: '26px',
    fontWeight: 600,
    letterSpacing: '-0.005em',
  },
  pencil: { width: 26, height: 26 },
  state: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: '1px 15px',
    paddingInline: '24px 12px',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: 4 },
  dotDue: { backgroundColor: marks.due },
  dotPast: { backgroundColor: marks.past },
  dotSettled: { backgroundColor: marks.settled },
  icon: { width: '100%', height: '100%' },
  count: { paddingInlineEnd: 6, fontSize: 13, color: tokens.mutedForeground },
  failing: {
    minWidth: 20,
    boxSizing: 'border-box',
    paddingInline: 6,
    borderRadius: 10,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'center',
    color: tokens.danger,
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 11%, ${tokens.surface})`,
  },
  // the two answers take the place of the word while the entry is pointed at
  waiting: {
    display: 'inline-flex',
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '21px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.generatedFrom,
    backgroundColor: `color-mix(in oklab, ${tokens.generatedFrom} 9%, ${tokens.surface})`,
  },
  answered: {
    '--said': {
      default: 'inline-flex',
      [stylex.when.ancestor(':hover')]: 'none',
      [stylex.when.ancestor(':focus-within')]: 'none',
    },
    '--answers': {
      default: 'none',
      [stylex.when.ancestor(':hover')]: 'inline-flex',
      [stylex.when.ancestor(':focus-within')]: 'inline-flex',
    },
    display: 'contents',
    pointerEvents: 'auto',
  },
  said: { display: 'var(--said)' },
  answers: { display: 'var(--answers)', gap: 2, marginInlineEnd: -1 },
  answer: { width: 26, height: 26, pointerEvents: 'auto' },
  take: { color: marks.settled },
  mark: { width: '100%', height: '100%' },
})

const DOTS = {
  due: styles.dotDue,
  past: styles.dotPast,
  settled: styles.dotSettled,
} as const

export function FormulaRail({
  name,
  titleRef,
  state,
  onDetails,
  place,
  onGo,
  examples,
  proposal,
  parameterCount,
  addParameter,
  children,
}: {
  readonly name: string
  readonly titleRef?: (node: HTMLElement | null) => void
  readonly state: DraftState
  /** changes what it is called; left out where that may not be */
  readonly onDetails?: () => void
  readonly place: Place
  readonly onGo: (place: Place) => void
  readonly examples: { readonly count: number; readonly failing: number }
  /** what the assistant proposes, while nobody has decided about it */
  readonly proposal: { readonly onTake: () => void; readonly onClose: () => void } | null
  readonly parameterCount: number
  /** the key that adds one, beside their number */
  readonly addParameter?: ReactNode
  /** the parameters themselves, listed under their entry */
  readonly children?: ReactNode
}) {
  const icon = stylex.props(styles.icon)
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <PageLink page="assessment-formula/list" className={stylex.props(styles.back).className}>
          <ArrowLeftIcon aria-hidden {...stylex.props(styles.backIcon)} />
          {m.list_title()}
        </PageLink>
        <span aria-hidden {...stylex.props(styles.rule)} />
        <div {...stylex.props(styles.named)}>
          <div {...stylex.props(styles.nameLine)}>
            <h1 ref={titleRef} title={name} {...stylex.props(styles.name)}>
              {name}
            </h1>
            {onDetails !== undefined && (
              <IconKey
                label={m.editor_detailsOpen()}
                data-testid="formula-details-open"
                onClick={onDetails}
                xstyle={styles.pencil}
              >
                <PencilIcon size={14} aria-hidden />
              </IconKey>
            )}
          </div>
          <p
            role="status"
            data-testid="formula-state"
            data-state={state.key}
            {...stylex.props(styles.state)}
          >
            <span aria-hidden {...stylex.props(styles.dot, DOTS[state.tone])} />
            {state.words}
          </p>
        </div>
      </div>
      <RailList label={m.workbench_rail()}>
        <RailEntry
          id="code"
          icon={<CodeIcon {...icon} />}
          label={m.editor_source()}
          chosen={place.kind === 'code'}
          onPick={() => onGo({ kind: 'code' })}
        />
        <RailEntry
          id="examples"
          icon={<ListChecksIcon {...icon} />}
          label={m.editor_tests()}
          chosen={place.kind === 'examples'}
          onPick={() => onGo({ kind: 'examples' })}
          rides={examples.failing > 0}
          end={
            examples.failing > 0 ? (
              <span
                data-testid="formula-failing"
                aria-label={m.examples_failingCount({ count: examples.failing })}
                {...stylex.props(styles.failing)}
              >
                {examples.failing}
              </span>
            ) : (
              <span {...stylex.props(styles.count)}>{examples.count}</span>
            )
          }
        />
        <RailEntry
          id="versions"
          icon={<HistoryIcon {...icon} />}
          label={m.history_title()}
          chosen={place.kind === 'versions'}
          inset
          onPick={() => onGo({ kind: 'versions', of: null })}
        />
        {proposal !== null && (
          <span {...stylex.props(stylex.defaultMarker())}>
            <RailEntry
              id="proposal"
              icon={<SparkleIcon {...stylex.props(generated.mark, styles.mark)} />}
              label={m.review_entry()}
              words={generated.ink}
              chosen={place.kind === 'proposal'}
              onPick={() => onGo({ kind: 'proposal' })}
              end={
                <span {...stylex.props(styles.answered)}>
                  <span data-testid="formula-proposal-waits" {...stylex.props(styles.said)}>
                    <span {...stylex.props(styles.waiting)}>{m.review_waits()}</span>
                  </span>
                  <span {...stylex.props(styles.answers)}>
                    <IconKey
                      label={m.review_take()}
                      data-testid="formula-proposal-take"
                      onClick={proposal.onTake}
                      xstyle={[styles.answer, styles.take]}
                    >
                      <CheckIcon size={15} strokeWidth={2.6} aria-hidden />
                    </IconKey>
                    <IconKey
                      label={m.review_close()}
                      data-testid="formula-proposal-close"
                      onClick={proposal.onClose}
                      xstyle={styles.answer}
                    >
                      <XIcon size={15} aria-hidden />
                    </IconKey>
                  </span>
                </span>
              }
            />
          </span>
        )}
        <RailEntry
          id="parameters"
          icon={<SlidersHorizontalIcon {...icon} />}
          label={m.parameters_label()}
          chosen={place.kind === 'parameters'}
          onPick={() => onGo({ kind: 'parameters' })}
          end={
            <>
              <span {...stylex.props(styles.count)}>{parameterCount}</span>
              {addParameter}
            </>
          }
        />
      </RailList>
      {children}
      <RailFold preference="workbench-rail-folded" label={m.workbench_foldRail()} />
    </>
  )
}
