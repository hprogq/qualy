import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  list: {
    maxHeight: 280,
    margin: 0,
    padding: 5,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    listStyle: 'none',
  },
  line: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 10,
    paddingInline: 9,
    borderRadius: 7,
    fontSize: 14,
    lineHeight: '20px',
    cursor: 'pointer',
  },
  here: { backgroundColor: tokens.selectedSurface },
  words: { minWidth: 0, paddingBlock: 5, overflowWrap: 'anywhere' },
  tick: { width: 14, height: 14, flexShrink: 0, marginInlineStart: 'auto' },
  none: { margin: 0, padding: 10, fontSize: 13, color: tokens.mutedForeground },
})

export interface Pick {
  readonly value: string
  readonly label: string
  /** it is not among them yet, and would be from now on */
  readonly fresh?: boolean
}

/** what may be chosen for a cell, under the words somebody looks for it by; the hand stays in those */
export function Picks({
  picks,
  at,
  value,
  onPick,
}: {
  readonly picks: readonly Pick[]
  readonly at: number
  /** what the cell says now */
  readonly value: string
  readonly onPick: (value: string) => void
}) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' })
  }, [at])
  if (picks.length === 0) return <p {...stylex.props(styles.none)}>{m.rows_noPicks()}</p>
  return (
    <ul ref={list} role="listbox" aria-label={m.rows_picks()} {...stylex.props(styles.list)}>
      {picks.map((pick, place) => (
        <li
          key={pick.value}
          role="option"
          aria-selected={place === at}
          // the words it is looked for by keep the hand
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onPick(pick.value)}
          {...stylex.props(styles.line, place === at && styles.here)}
        >
          <span {...stylex.props(styles.words)}>
            {pick.fresh === true ? m.rows_newPick({ name: pick.label }) : pick.label}
          </span>
          {pick.value === value && <CheckIcon aria-hidden {...stylex.props(styles.tick)} />}
        </li>
      ))}
    </ul>
  )
}
