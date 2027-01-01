import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import type { Message } from '@qualy/i18n-contract'
import type { ReviewDto } from '../dto.ts'
import { type BenchAct, whyNot } from './acts.ts'
import * as m from '#messages'

// The four things a reviewer may do with a claim. All four stand here
// whatever the claim is: one that may not be done now says why.

const styles = stylex.create({
  foot: {
    position: 'relative',
    display: { default: 'flex', [breakpoints.phone]: 'grid' },
    boxSizing: 'border-box',
    gridTemplateColumns: { default: null, [breakpoints.phone]: '1fr 1fr' },
    minHeight: 62,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: { default: 0, [breakpoints.phone]: 10 },
    paddingBlockEnd: {
      default: 0,
      [breakpoints.phone]: 'max(12px, env(safe-area-inset-bottom))',
    },
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  grow: { display: { default: 'block', [breakpoints.phone]: 'none' }, flexGrow: 1 },
  key: { height: { default: 40, [breakpoints.phone]: 44 }, gap: 9, fontWeight: 500 },
  strong: {
    width: { default: 158, [breakpoints.phone]: 'auto' },
    height: { default: 40, [breakpoints.phone]: 48 },
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    fontWeight: 600,
  },
  open: { backgroundColor: tokens.surfaceMuted },
  // told apart from the ones that may be pressed at once, and answering all the same
  quiet: {
    color: tokens.mutedForeground,
    backgroundColor: { default: tokens.surfaceInset, ':hover': tokens.surfaceInset },
  },
  blocked: { cursor: 'not-allowed' },
  capQuiet: { opacity: 0.55 },
  cap: { display: { default: 'inline-flex', [breakpoints.phone]: 'none' } },
  says: {
    minWidth: 0,
    gridColumnStart: { default: null, [breakpoints.phone]: '1' },
    gridColumnEnd: { default: null, [breakpoints.phone]: '-1' },
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  across: { gridColumnStart: '1', gridColumnEnd: '-1' },
})

const KEYS: readonly {
  readonly act: BenchAct
  readonly word: Message
  readonly letter: string
  readonly strong?: boolean
}[] = [
  { act: 'supplement', word: m.bench_ask, letter: 'S' },
  { act: 'escalate', word: m.bench_raise, letter: 'E' },
  { act: 'reject', word: m.bench_refuse, letter: 'R', strong: true },
  { act: 'approve', word: m.bench_pass, letter: 'A', strong: true },
]

export function ActFoot({
  review,
  owes,
  open,
  onAct,
}: {
  review: ReviewDto
  /** what an approval still waits for: its key is quiet until then, and leads to it all the same */
  owes: string | undefined
  /** the one whose window stands open */
  open: BenchAct | null
  onAct: (act: BenchAct) => void
}) {
  return (
    <footer data-testid="bench-acts" {...stylex.props(styles.foot)}>
      {KEYS.map(({ act, word, letter, strong = false }) => {
        const why = whyNot(review, act)
        const blocked = why !== undefined
        const waits = act === 'approve' && !blocked ? owes : undefined
        const quiet = blocked || (waits !== undefined && open !== act)
        const says = why ?? (open === act ? undefined : waits)
        const key = (
          <Button
            key={act}
            // the one that settles it is filled until some window is open:
            // then the key to press is in that window
            variant={act === 'approve' && open === null && !quiet ? 'default' : 'outline'}
            aria-expanded={open === act}
            // in reach all the same: hovered or pressed, it says why it does nothing
            aria-disabled={blocked || undefined}
            data-act={act}
            onClick={() => (why === undefined ? onAct(act) : toast.info(why))}
            className={
              stylex.props(
                styles.key,
                strong && styles.strong,
                open === act && styles.open,
                quiet && styles.quiet,
                blocked && styles.blocked,
              ).className
            }
          >
            {word()}
            <Kbd xstyle={[styles.cap, quiet && styles.capQuiet]}>{letter}</Kbd>
          </Button>
        )
        return [
          act === 'reject' && <span key="grow" {...stylex.props(styles.grow)} />,
          says !== undefined ? (
            <Tooltip key={act}>
              <TooltipTrigger asChild>{key}</TooltipTrigger>
              <TooltipContent>{says}</TooltipContent>
            </Tooltip>
          ) : (
            key
          ),
        ]
      })}
    </footer>
  )
}

/** a foot that says something instead: whom the claim waits for, or that it is settled */
export function SaidFoot({ says, children }: { says: string; children?: ReactNode }) {
  return (
    <footer data-testid="bench-said" {...stylex.props(styles.foot)}>
      <span role="status" {...stylex.props(styles.says)}>
        {says}
      </span>
      <span {...stylex.props(styles.grow)} />
      {children !== undefined && <div {...stylex.props(styles.across)}>{children}</div>}
    </footer>
  )
}
