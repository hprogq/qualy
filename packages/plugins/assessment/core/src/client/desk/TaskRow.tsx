import { createContext, type ReactNode, use, useLayoutEffect } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { spanWord } from '../claims/words.ts'
import * as m from '#messages'

// One thing that waits on the reader: what it is and what it is about, until
// when, and the key that begins it. Another part of the product puts its own
// row into the same list, and the list counts it.

const DAY = 86_400_000

const styles = stylex.create({
  // in the hand the key stands beside all of it, in the middle: what it is,
  // and until when under that
  row: {
    boxSizing: 'border-box',
    display: { default: 'flex', [breakpoints.phone]: 'grid' },
    gridTemplateColumns: { default: null, [breakpoints.phone]: 'minmax(0, 1fr) auto' },
    minHeight: 66,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: { default: 16, [breakpoints.phone]: 12 },
    rowGap: { default: 8, [breakpoints.phone]: 0 },
    marginInline: -12,
    paddingBlock: { default: 10, [breakpoints.phone]: 11 },
    paddingInline: 12,
    borderRadius: 10,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  open: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 300, [breakpoints.phone]: '100%' },
    alignItems: 'flex-start',
    gap: { default: 14, [breakpoints.phone]: 12 },
    // a line of its own under a thumb is taller than its words
    marginBlock: { default: 0, [breakpoints.phone]: -10 },
    paddingBlock: { default: 0, [breakpoints.phone]: 10 },
    paddingInline: 0,
    borderRadius: tokens.radiusSm,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  words: { minWidth: 0 },
  names: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 },
  name: {
    minWidth: 0,
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: '23px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  where: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  note: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    overflow: 'hidden',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  left: {
    flexShrink: 0,
    minWidth: { default: 150, [breakpoints.phone]: 0 },
    gridColumn: { default: null, [breakpoints.phone]: 1 },
    marginInlineStart: { default: 0, [breakpoints.phone]: 36 },
    whiteSpace: 'nowrap',
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    fontVariantNumeric: 'tabular-nums',
  },
  // on one line in the hand, where every line counts
  leftSome: { paddingBlockStart: { default: 0, [breakpoints.phone]: 2 } },
  leftTop: {
    display: { default: 'block', [breakpoints.phone]: 'inline' },
    marginInlineEnd: { default: 0, [breakpoints.phone]: 8 },
    fontSize: 14,
    lineHeight: '21px',
    fontWeight: 500,
  },
  soon: { fontWeight: 600, color: tokens.warningForeground },
  leftBy: {
    display: { default: 'block', [breakpoints.phone]: 'inline' },
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  keys: {
    display: 'flex',
    flexShrink: 0,
    width: { default: 180, [breakpoints.phone]: 'auto' },
    gridRow: { default: null, [breakpoints.phone]: '1 / span 2' },
    gridColumn: { default: null, [breakpoints.phone]: 2 },
    marginInlineStart: 'auto',
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    alignItems: { default: 'center', [breakpoints.phone]: 'stretch' },
    justifyContent: 'flex-end',
    gap: 4,
  },
  key: { height: { default: 36, [breakpoints.phone]: 44 }, minWidth: 92 },
})

/** how a row of another part of the product lets the list know it is there */
export const TaskTelling = createContext<((by: 1 | -1) => void) | null>(null)

export function TaskRow({
  task,
  mark,
  title,
  where,
  note,
  dueAt,
  now,
  keys,
  onOpen,
  onNear,
  ...data
}: {
  /** which it is, among everything that waits */
  task: string
  mark: ReactNode
  title: string
  /** what it is about, where its title does not say so */
  where: string
  note: string | null
  dueAt: number | null
  now: number
  keys: ReactNode
  onOpen: () => void
  /** whether the pointer or the keyboard is at it */
  onNear?: (near: boolean) => void
} & Readonly<Record<`data-${string}`, string | number | undefined>>) {
  const when = useWhen()
  const tell = use(TaskTelling)
  useLayoutEffect(() => {
    if (tell === null) return
    tell(1)
    return () => tell(-1)
  }, [tell])
  const left = dueAt === null ? null : dueAt - now
  return (
    <div
      data-task={task}
      {...data}
      onMouseEnter={() => onNear?.(true)}
      onMouseLeave={() => onNear?.(false)}
      onFocus={() => onNear?.(true)}
      onBlur={() => onNear?.(false)}
      {...stylex.props(styles.row)}
    >
      <button type="button" onClick={onOpen} {...stylex.props(styles.open)}>
        {mark}
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.names)}>
            <span {...stylex.props(styles.name)}>{title}</span>
            {where !== title && where !== '' && (
              <span {...stylex.props(styles.where)}>{where}</span>
            )}
          </span>
          {note !== null && note !== '' && <span {...stylex.props(styles.note)}>{note}</span>}
        </span>
      </button>
      <span {...stylex.props(styles.left, left !== null && styles.leftSome)}>
        {left !== null && dueAt !== null && (
          <>
            <span {...stylex.props(styles.leftTop, left < DAY && styles.soon)}>
              {m.claims_timeLeft({ left: spanWord(left) })}
            </span>
            <span {...stylex.props(styles.leftBy)}>{m.deadline_at({ at: when.until(dueAt) })}</span>
          </>
        )}
      </span>
      <span {...stylex.props(styles.keys)}>{keys}</span>
    </div>
  )
}

/** the key at the end of it; stronger where it has to be done by a time */
export function TaskKey({
  strong,
  disabled = false,
  onPress,
  children,
}: {
  strong: boolean
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant={strong ? 'default' : 'outline'}
      disabled={disabled}
      onClick={onPress}
      className={stylex.props(styles.key).className}
    >
      {children}
    </Button>
  )
}
