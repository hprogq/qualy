import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { EllipsisVerticalIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { optionsMost } from '../../../scoring/score-table.ts'
import { conditionKey, optionKey } from './places.ts'
import * as m from '#messages'

// What can be done to a row, a column or a whole condition of a score table,
// behind a key that shows where the hand or the pointer is.

const styles = stylex.create({
  acts: {
    display: 'inline-flex',
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-within')]: 1,
      ':has([data-state=open])': 1,
      '@media (hover: none)': 1,
    },
  },
  // over the end of the heading it belongs to, on the heading's own ground:
  // a heading gives it no room of its own
  over: {
    position: 'absolute',
    insetInlineEnd: 4,
    insetBlockStart: 'calc(50% - 12px)',
    borderRadius: 6,
    backgroundColor: tokens.surfaceInset,
  },
  key: { color: tokens.mutedForeground },
  menu: { minWidth: '10rem' },
  held: { display: 'flex', flexDirection: 'column', gap: 1 },
  why: { fontSize: 12, lineHeight: 1.4, color: tokens.mutedForeground },
})

/** the same acts, by what they are called done to a row and to a column */
const WORDS = [
  {
    before: m.items_tableInsertAbove,
    after: m.items_tableInsertBelow,
    back: m.items_tableMoveUp,
    onward: m.items_tableMoveDown,
    remove: m.items_tableRemoveRow,
  },
  {
    before: m.items_tableInsertBefore,
    after: m.items_tableInsertAfter,
    back: m.items_tableMoveLeft,
    onward: m.items_tableMoveRight,
    remove: m.items_tableRemoveColumn,
  },
] as const

export interface OptionActing {
  readonly insert: (axis: number, at: number) => void
  readonly move: (axis: number, from: number, to: number) => void
  readonly remove: (axis: number, at: number) => void
}

export function OptionActs({
  axis,
  at,
  count,
  name,
  held,
  acting,
}: {
  /** 0 for a row, 1 for a column */
  axis: 0 | 1
  at: number
  /** how many of them there are */
  count: number
  name: string
  /** records are determined as it already */
  held: boolean
  acting: OptionActing
}) {
  const words = WORDS[axis]
  const full = count >= optionsMost(axis)
  return (
    <Acts name={name} place={optionKey(axis, at)} over={axis === 1}>
      <DropdownMenuItem disabled={full} onSelect={() => acting.insert(axis, at)}>
        {words.before()}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={full} onSelect={() => acting.insert(axis, at + 1)}>
        {words.after()}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={at === 0} onSelect={() => acting.move(axis, at, at - 1)}>
        {words.back()}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={at === count - 1} onSelect={() => acting.move(axis, at, at + 1)}>
        {words.onward()}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <Removal
        label={words.remove()}
        disabled={count === 1}
        why={held ? m.items_tableOptionHeld() : undefined}
        onSelect={() => acting.remove(axis, at)}
      />
    </Acts>
  )
}

export function ConditionActs({
  axis,
  name,
  held,
  onRemove,
}: {
  axis: 0 | 1
  name: string
  /** records are determined by it already */
  held: boolean
  onRemove: () => void
}) {
  return (
    <Acts name={name} place={conditionKey(axis)} over>
      <Removal
        label={m.items_tableRemoveCondition()}
        why={held ? m.items_tableConditionHeld() : undefined}
        onSelect={onRemove}
      />
    </Acts>
  )
}

function Acts({
  name,
  place,
  over,
  children,
}: {
  name: string
  place: string
  over: boolean
  children: ReactNode
}) {
  return (
    <span {...stylex.props(styles.acts, over && styles.over)}>
      <DropdownMenu align="end">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            // the way through the table is its cells; this one is an arrow away
            tabIndex={-1}
            data-cell={place}
            aria-label={m.items_tableActionsOf({ place: name })}
            {...stylex.props(styles.key)}
          >
            <EllipsisVerticalIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className={stylex.props(styles.menu).className}>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

/** taking something out, or why it has to stay */
function Removal({
  label,
  disabled = false,
  why,
  onSelect,
}: {
  label: string
  disabled?: boolean
  why: string | undefined
  onSelect: () => void
}) {
  return (
    <DropdownMenuItem
      variant="destructive"
      disabled={disabled || why !== undefined}
      onSelect={onSelect}
    >
      {why === undefined ? (
        label
      ) : (
        <span {...stylex.props(styles.held)}>
          {label}
          <span {...stylex.props(styles.why)}>{why}</span>
        </span>
      )}
    </DropdownMenuItem>
  )
}
