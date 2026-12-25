import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { spanWord, titleOf } from '../../claims/words.ts'
import type { WaitingDto } from '../desk/use-desk.ts'
import * as m from '#messages'

// The run as a list, for going to one of them out of its turn.

const styles = stylex.create({
  head: { display: 'flex', alignItems: 'baseline', gap: 8, padding: '14px 18px 8px' },
  title: { fontWeight: 600 },
  many: { marginInlineStart: 'auto', fontSize: 13, color: tokens.mutedForeground },
  list: {
    maxHeight: { default: 'min(560px, calc(100dvh - 160px))', [breakpoints.phone]: '60dvh' },
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingInline: 8,
    paddingBlockEnd: 8,
  },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 48,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 5,
    paddingInline: 10,
    borderRadius: 9,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  here: { backgroundColor: tokens.surfaceMuted },
  who: {
    width: 64,
    flexShrink: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  words: { minWidth: 0, flexGrow: 1 },
  line: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  item: { fontSize: 12.5, lineHeight: '17px', color: tokens.mutedForeground },
  waited: {
    flexShrink: 0,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  none: { margin: 0, paddingBlock: 12, paddingInline: 10, color: tokens.mutedForeground },
})

export function QueueList({
  rows,
  currentId,
  left,
  now,
  onOpen,
}: {
  rows: readonly WaitingDto[]
  currentId: string
  /** how many wait in the run altogether */
  left: number
  now: number
  onOpen: (instanceId: string) => void
}) {
  const here = useRef<HTMLButtonElement | null>(null)
  // opened on the claim that is being judged, for the arrows to go on from
  useEffect(() => {
    here.current?.scrollIntoView({ block: 'nearest' })
    here.current?.focus({ preventScroll: true })
  }, [])
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.title)}>{m.bench_queue()}</span>
        <span {...stylex.props(styles.many)}>{m.bench_queueLeft({ count: left })}</span>
      </div>
      <div
        role="listbox"
        aria-label={m.bench_queue()}
        onKeyDown={(event) => {
          const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
          if (by === 0) return
          event.preventDefault()
          const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')]
          const at = options.indexOf(document.activeElement as HTMLElement)
          options[Math.max(0, Math.min(options.length - 1, at + by))]?.focus()
        }}
        {...stylex.props(styles.list)}
      >
        {rows.map((row) => {
          const current = row.instanceId === currentId
          return (
            <button
              key={row.instanceId}
              ref={current ? here : undefined}
              type="button"
              role="option"
              aria-selected={current}
              data-row={row.instanceId}
              onClick={() => onOpen(row.instanceId)}
              {...stylex.props(styles.row, current && styles.here)}
            >
              <span {...stylex.props(styles.who)}>{row.participantName}</span>
              <span {...stylex.props(styles.words)}>
                <span {...stylex.props(styles.line)}>{titleOf(row.name, row.itemTitle)}</span>
                <span {...stylex.props(styles.line, styles.item)}>{row.itemTitle}</span>
              </span>
              {row.waitingSince !== null && (
                <span {...stylex.props(styles.waited)}>
                  {spanWord(Math.max(0, now - Date.parse(row.waitingSince)))}
                </span>
              )}
            </button>
          )
        })}
        {rows.length === 0 && <p {...stylex.props(styles.none)}>{m.bench_queueNone()}</p>}
      </div>
    </>
  )
}
