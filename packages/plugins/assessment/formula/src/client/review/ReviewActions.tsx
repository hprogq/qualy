import * as stylex from '@stylexjs/stylex'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { CheckIcon, SparklesIcon, XIcon } from 'lucide-react'

import type { ReviewStanding } from './review-state.ts'
import * as m from '#messages'

// The two things an author does with a proposal under review: put it down,
// or put it into the editor - its code and its examples together, which is
// why they float over the foot of the whole page and belong to no one pane,
// and why the way in says what of the two it would carry. On a phone they
// stand at the foot where saving and publishing stand otherwise. Where the
// proposal stands is said on the line at the foot of the workbench, and
// here only as why it cannot go in yet.

const rise = stylex.keyframes({
  from: { transform: 'translateY(6px)', opacity: 0 },
  to: { transform: 'translateY(0)', opacity: 1 },
})

const REDUCED = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  float: {
    display: 'flex',
    pointerEvents: 'auto',
    flexShrink: 0,
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
    gap: 6,
    paddingBlock: 4,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceElevated,
    boxShadow: tokens.elevation2,
    fontSize: 13,
    animationName: { default: rise, [REDUCED]: 'none' },
    animationDuration: '160ms',
    animationTimingFunction: 'ease-out',
  },
  name: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    color: tokens.foreground,
  },
  rule: {
    width: 1,
    height: 16,
    flexShrink: 0,
    marginInline: 6,
    backgroundColor: tokens.border,
  },
  // a disabled button takes no pointer: the reason hangs on what holds it
  held: { display: 'inline-flex' },
  action: { display: 'inline-flex', flexShrink: 0 },
  phoneActions: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 8,
    flexGrow: 1,
    minWidth: 0,
  },
  heldWide: { display: 'flex', minWidth: 0 },
  wide: { width: '100%', minWidth: 0, paddingInline: 8 },
  phoneLabel: { whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.2 },
})

/** what of the proposal would go into the editor */
export interface ReviewScope {
  readonly save?: boolean
  readonly code: boolean
  readonly examples: boolean
}

const applyWords = (scope: ReviewScope) =>
  scope.save
    ? m.review_saveNow()
    : scope.code && scope.examples
      ? m.review_applyBoth()
      : scope.examples
        ? m.review_applyExamples()
        : scope.code
          ? m.review_applyCode()
          : m.review_apply()

/** the way into the editor: what it would carry, and why it is closed while it is */
function Apply({
  standing,
  scope,
  wide,
  onApply,
}: {
  readonly standing: ReviewStanding
  readonly scope: ReviewScope
  readonly wide: boolean
  readonly onApply: () => void
}) {
  const button = (
    <Button
      size={wide ? 'lg' : 'sm'}
      data-testid="formula-review-apply"
      disabled={!standing.appliable}
      onClick={onApply}
      className={wide ? stylex.props(styles.wide).className : undefined}
    >
      {wide ? null : <CheckIcon aria-hidden />}
      {wide ? (
        <span {...stylex.props(styles.phoneLabel)}>{applyWords(scope)}</span>
      ) : (
        applyWords(scope)
      )}
    </Button>
  )
  if (standing.appliable) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} {...stylex.props(wide ? styles.heldWide : styles.held)}>
          {button}
        </span>
      </TooltipTrigger>
      <TooltipContent>{standing.words}</TooltipContent>
    </Tooltip>
  )
}

function Redo({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" data-testid="formula-review-redo" onClick={onClick}>
      {m.review_redo()}
    </Button>
  )
}
interface Decisions {
  readonly redo?: (() => void) | undefined
  readonly saving?: boolean
  readonly standing: ReviewStanding
  readonly scope: ReviewScope
  readonly onApply: () => void
  readonly onDiscard: () => void
}

/** the two decisions afloat over the foot of the page, named for the proposal */
export function ReviewFloat({
  redo,
  saving,
  title,
  mark,
  standing,
  scope,
  onApply,
  onDiscard,
}: Decisions & {
  readonly title: string
  /** the mark of whoever put the proposal up, from the few the workbench draws */
  readonly mark?: 'sparkles' | undefined
}) {
  // The label changes with the choices. Measure it in the current language,
  // keeping the group centred while it grows or shrinks.
  const action = useRef<HTMLSpanElement>(null)
  const previous = useRef<number | null>(null)
  useLayoutEffect(() => {
    const node = action.current
    if (!node) return
    const from = previous.current
    const width = node.offsetWidth
    previous.current = width
    if (from === null || from === width || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    const motion = node.animate(
      [
        { width: `${from}px`, overflow: 'hidden' },
        { width: `${width}px`, overflow: 'hidden' },
      ],
      { duration: 160, easing: 'ease-out' },
    )
    return () => motion.cancel()
  }, [scope.code, scope.examples])
  return (
    <div
      role="group"
      aria-label={title}
      data-testid="formula-review-actions"
      {...stylex.props(styles.float)}
    >
      <span {...stylex.props(styles.name)}>
        {mark === 'sparkles' ? <SparklesIcon size={14} aria-hidden /> : null}
        {title}
      </span>
      <span aria-hidden {...stylex.props(styles.rule)} />
      {redo ? (
        <Redo onClick={redo} />
      ) : (
        <>
          <Button
            disabled={saving}
            variant="ghost"
            size="sm"
            data-testid="formula-review-discard"
            onClick={onDiscard}
          >
            <XIcon aria-hidden />
            {m.review_discard()}
          </Button>
          <span ref={action} {...stylex.props(styles.action)}>
            <Apply standing={standing} scope={scope} wide={false} onApply={onApply} />
          </span>
        </>
      )}
    </div>
  )
}

/** the two decisions at the foot of a phone, where saving and publishing stand otherwise */
export function ReviewFoot({
  standing,
  scope,
  onApply,
  onDiscard,
  redo,
  saving,
}: Decisions): ReactNode {
  if (redo) return <Redo onClick={redo} />
  return (
    <div {...stylex.props(styles.phoneActions)}>
      <Button
        disabled={saving}
        variant="outline"
        size="lg"
        data-testid="formula-review-discard"
        onClick={onDiscard}
        className={stylex.props(styles.wide).className}
      >
        {m.review_discard()}
      </Button>
      <Apply standing={standing} scope={scope} wide onApply={onApply} />
    </div>
  )
}
