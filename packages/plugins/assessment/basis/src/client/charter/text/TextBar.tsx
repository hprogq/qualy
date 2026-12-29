import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeOffIcon,
  ListIndentDecreaseIcon,
  ListIndentIncreaseIcon,
  MergeIcon,
} from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { mayMerge, mayMove } from './acts.ts'
import { leftIn } from './left-in.ts'
import type { LeftOut, Text } from './state.ts'
import type { Hand } from './use-hand.ts'
import * as m from '#messages'

// The line over the text while it is put right: how many clauses it has, what
// still has to be looked at, what was left out, and what may be done with
// several that are chosen.

const styles = stylex.create({
  bar: {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    height: 45,
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    paddingInline: '28px 12px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  name: { fontSize: 13.5, fontWeight: 600, color: tokens.foreground },
  count: { fontVariantNumeric: 'tabular-nums' },
  spring: { minWidth: 0, flexGrow: 1 },
  clean: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: tokens.surfaceMutedForeground,
  },
  ok: { width: 14, height: 14, flexShrink: 0, color: tokens.successForeground },
  parted: { width: 1, height: 14, flexShrink: 0, backgroundColor: tokens.border },
  due: { fontWeight: 500, color: tokens.warningForeground },
  steps: { display: 'flex', alignItems: 'center', gap: 1 },
  at: {
    minWidth: 44,
    textAlign: 'center',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
  },
  window: { padding: '8px 14px' },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  line: {
    display: 'flex',
    minHeight: 40,
    alignItems: 'center',
    gap: 10,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  what: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  where: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  back: { flexShrink: 0, marginInlineStart: 'auto' },
})

export const SubBar = ({
  children,
  still = false,
}: {
  readonly children: ReactNode
  /** a press on its keys leaves the hand where it is, for the next key to go there */
  readonly still?: boolean
}) => (
  <div
    {...(still ? { onMouseDown: (event) => event.preventDefault() } : {})}
    {...stylex.props(styles.bar)}
  >
    {children}
  </div>
)

export const SubName = ({
  children,
  count,
}: {
  readonly children: ReactNode
  readonly count?: number
}) => (
  <>
    <span {...stylex.props(styles.name)}>{children}</span>
    {count !== undefined && <span {...stylex.props(styles.count)}>{count}</span>}
  </>
)

/** what was left out, and the way back for each of it */
export function LeftOutKey({
  dropped,
  paged,
  onBack,
}: {
  readonly dropped: readonly LeftOut[]
  readonly paged: boolean
  readonly onBack: (places: readonly number[]) => void
}) {
  const [open, setOpen] = useState(false)
  const left = leftIn(dropped, paged)
  const many = left.reduce((sum, { places }) => sum + places.length, 0)
  if (many === 0) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" data-testid="left-out">
          {m.left_count({ count: many })}
          <ChevronDownIcon aria-hidden size={13} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" width={380} fitViewport xstyle={styles.window}>
        <ul {...stylex.props(styles.list)}>
          {left.map(({ key, name, where, places }) => (
            <li key={key} {...stylex.props(styles.line)}>
              <span title={name} {...stylex.props(styles.what)}>
                {name}
              </span>
              {where !== '' && <span {...stylex.props(styles.where)}>{where}</span>}
              <span {...stylex.props(styles.back)}>
                <Button variant="ghost" size="sm" onClick={() => onBack(places)}>
                  {m.left_back()}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** the line as long as nothing is chosen */
export function TextBar({
  count,
  left,
  children,
}: {
  /** how many clauses an institution would count */
  readonly count: number
  /** the places nobody has settled yet, and which of them is asked about */
  readonly left: {
    readonly many: number
    readonly at: number | null
    readonly onStep: (by: 1 | -1) => void
  }
  readonly children?: ReactNode
}) {
  const { many, at, onStep } = left
  return (
    <SubBar>
      <SubName count={count}>{m.view_clauses()}</SubName>
      <span {...stylex.props(styles.spring)} />
      {many === 0 ? (
        <span {...stylex.props(styles.clean)}>
          <CheckIcon aria-hidden strokeWidth={2.2} {...stylex.props(styles.ok)} />
          {m.proof_clean()}
        </span>
      ) : (
        <>
          <span {...stylex.props(styles.due)}>{m.proof_due()}</span>
          <span {...stylex.props(styles.steps)}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.proof_previous()}
              title={m.proof_previous()}
              onClick={() => onStep(-1)}
            >
              <ChevronLeftIcon aria-hidden />
            </Button>
            <span data-testid="doubt-at" {...stylex.props(styles.at)}>
              {m.proof_atOf({ at: at === null ? 0 : at + 1, of: many })}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.proof_next()}
              title={m.proof_next()}
              onClick={() => onStep(1)}
            >
              <ChevronRightIcon aria-hidden />
            </Button>
          </span>
        </>
      )}
      {children !== undefined && children !== null && children !== false && (
        <>
          <span aria-hidden {...stylex.props(styles.parted)} />
          {children}
        </>
      )}
    </SubBar>
  )
}

/** and the same line with what may be done with several of them */
export function ChosenBar({ text, hand }: { readonly text: Text; readonly hand: Hand }) {
  const { chosen, act } = hand
  return (
    <SubBar still>
      <SubName>{m.clauses_chosen({ count: chosen.size })}</SubName>
      <Button
        variant="outline"
        size="sm"
        disabled={!mayMove(text, chosen, -1)}
        onClick={() => act('out')}
        data-testid="chosen-out"
      >
        <ListIndentDecreaseIcon aria-hidden />
        {m.row_out()}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={!mayMove(text, chosen, 1)}
        onClick={() => act('in')}
        data-testid="chosen-in"
      >
        <ListIndentIncreaseIcon aria-hidden />
        {m.row_in()}
        <Kbd>Tab</Kbd>
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={!mayMerge(text, chosen)}
        onClick={() => act('merge')}
        data-testid="chosen-merge"
      >
        <MergeIcon aria-hidden />
        {m.row_mergeSeveral()}
      </Button>
      <Button variant="outline" size="sm" onClick={() => act('leave')} data-testid="chosen-leave">
        <EyeOffIcon aria-hidden />
        {m.row_leave()}
      </Button>
      <span {...stylex.props(styles.spring)} />
      <Button variant="ghost" size="sm" onClick={() => hand.choose([])}>
        {m.chosen_none()}
      </Button>
    </SubBar>
  )
}
