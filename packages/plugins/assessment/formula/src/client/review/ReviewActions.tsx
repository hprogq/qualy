import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { CheckIcon, XIcon } from 'lucide-react'
import { Hinted } from '../workbench/workbench-parts.tsx'
import type { ReviewStanding } from './review-state.ts'
import * as m from '#messages'

// The two things an author does with a proposal: put it down, or save it -
// its code, its parameters and its examples together, which is why they float
// over the foot of the whole page and belong to no one pane. On a phone they
// stand at the foot, where saving and publishing stand otherwise. A proposal
// made from a draft that has moved since can only be asked for again.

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
  phoneActions: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 8,
    flexGrow: 1,
    minWidth: 0,
  },
  wide: { width: '100%', minWidth: 0, paddingInline: 8 },
  phoneLabel: { whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.2 },
})

interface Decisions {
  readonly standing: ReviewStanding
  /** the draft is not what it was made from any more */
  readonly stale: boolean
  readonly saving: boolean
  readonly onApply: () => void
  readonly onDiscard: () => void
}

/** the way in, and why it is closed while it is */
function Apply({
  standing,
  wide = false,
  onApply,
}: Pick<Decisions, 'standing' | 'onApply'> & { readonly wide?: boolean }) {
  return (
    <Hinted hint={standing.appliable ? null : standing.words} wide={wide}>
      <Button
        size={wide ? 'lg' : 'sm'}
        data-testid="formula-review-apply"
        disabled={!standing.appliable}
        onClick={onApply}
        className={wide ? stylex.props(styles.wide).className : undefined}
      >
        {wide ? null : <CheckIcon aria-hidden />}
        {wide ? (
          <span {...stylex.props(styles.phoneLabel)}>{m.review_saveNow()}</span>
        ) : (
          m.review_saveNow()
        )}
      </Button>
    </Hinted>
  )
}

const Redo = ({ onClick }: { readonly onClick: () => void }) => (
  <Button size="sm" data-testid="formula-review-redo" onClick={onClick}>
    {m.review_redo()}
  </Button>
)

/** the two decisions afloat over the foot of the page, named for the proposal */
export function ReviewFloat({
  title,
  standing,
  stale,
  saving,
  onApply,
  onDiscard,
}: Decisions & { readonly title: string }) {
  return (
    <div
      role="group"
      aria-label={title}
      data-testid="formula-review-actions"
      {...stylex.props(styles.float)}
    >
      <span {...stylex.props(styles.name)}>{title}</span>
      <span aria-hidden {...stylex.props(styles.rule)} />
      {stale ? (
        <Redo onClick={onDiscard} />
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
          <Apply standing={standing} onApply={onApply} />
        </>
      )}
    </div>
  )
}

/** the two decisions at the foot of a phone */
export function ReviewFoot({ standing, stale, saving, onApply, onDiscard }: Decisions) {
  if (stale) return <Redo onClick={onDiscard} />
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
      <Apply standing={standing} wide onApply={onApply} />
    </div>
  )
}
