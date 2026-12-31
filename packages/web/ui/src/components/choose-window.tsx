'use client'

import { type KeyboardEvent, type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useIsMobile } from '../hooks/use-mobile.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { layout } from '../theme/layout.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'
import { Checkbox } from './checkbox.tsx'
import { WorkBody, type WorkFoot, WorkWindow } from './work-window.tsx'

// One thing chosen out of many that have to be looked at first: a list of
// them at the left, narrowed by what is looked for, and all there is to know
// of the one that is looked at beside it. Looking at one chooses nothing; the
// act at the foot does. In the hand the list stands there first, and one of
// it opens over it.

const styles = stylex.create({
  tools: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
  },
  seek: { width: 320, minWidth: 0, flexShrink: 1 },
  // in the hand there is no room for it beside the title
  strip: {
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    paddingBlock: 10,
    paddingInline: layout.pageGutter,
  },
  stripSeek: { minWidth: 0, flexGrow: 1 },
  list: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    padding: { default: 12, [breakpoints.phone]: '4px 8px 16px' },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  line: {
    display: 'block',
    boxSizing: 'border-box',
    width: '100%',
    marginBlockStart: { default: 2, ':first-child': 0 },
    paddingBlock: { default: '10px 11px', [breakpoints.phone]: '13px 14px' },
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 10,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lineOn: {
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 6%, transparent)`,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 6%, transparent)`,
      [breakpoints.phone]: { default: 'transparent', ':hover': 'transparent' },
    },
  },
  // the box is pressed by itself, and stands on the line it belongs to
  ticked: { position: 'relative', marginBlockStart: { default: 2, ':first-child': 0 } },
  tick: {
    position: 'absolute',
    zIndex: 1,
    insetInlineStart: 14,
    insetBlockStart: 'calc(50% - 9px)',
  },
  besideTick: { marginBlockStart: 0, paddingInlineStart: { default: 44, [breakpoints.phone]: 46 } },
  first: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
    fontWeight: 600,
  },
  says: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: { default: '20px', [breakpoints.phone]: '21px' },
    color: tokens.mutedForeground,
  },
  tag: {
    flexShrink: 0,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 11.5,
    lineHeight: '18px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 6%, transparent)`,
  },
  none: {
    margin: 0,
    paddingBlock: 44,
    paddingInline: 20,
    textAlign: 'center',
    color: tokens.mutedForeground,
  },
  detail: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: { default: '22px 30px', [breakpoints.phone]: '18px 28px' },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
})

export interface ChooseLine {
  readonly key: string
  readonly name: ReactNode
  /** a word beside its name: that it is the one in use, say */
  readonly tag?: string | undefined
  /** what it is, on a line under its name */
  readonly says?: ReactNode
  /** where several are chosen: whether this one is, which looking at it does not change */
  readonly tick?: {
    readonly label: string
    readonly on: boolean
    readonly disabled?: boolean | undefined
    readonly onTurn: () => void
  }
}

/** a word beside the name of something, as the lines of a list to choose from have it */
export function ChooseTag({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.tag)}>{children}</span>
}

export function ChooseWindow({
  open,
  testId,
  width = '57.5rem',
  title,
  seek,
  filter,
  label,
  lines,
  at,
  onLook,
  none,
  after,
  detail,
  bare = false,
  children,
  foot,
  onClose,
}: {
  open: boolean
  testId: string
  width?: string
  title: string
  /** the field it is looked for in, and what else narrows the list */
  seek?: ReactNode
  filter?: ReactNode
  /** what the list is of */
  label: string
  lines: readonly ChooseLine[]
  /** the one that is looked at; none while there is none to look at */
  at: string | null
  onLook: (key: string) => void
  /** what is said where the list has nothing in it */
  none: ReactNode
  /** at the end of the list: that there is more of it on its way */
  after?: ReactNode
  /** what is shown beside the list, for a reader who cannot see where it stands */
  detail: string
  /** it has a head and margins of its own, and scrolls by itself */
  bare?: boolean
  children: ReactNode
  foot: WorkFoot
  onClose: () => void
}) {
  const hand = useIsMobile()
  /** in the hand one half stands there at a time, and the list comes first */
  const [into, setInto] = useState(false)
  const read = hand && into && at !== null
  // the arrows go through the list as through any one-of-many
  const onKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    const next = lines[lines.findIndex(({ key }) => key === at) + by]
    if (next === undefined) return
    onLook(next.key)
    event.currentTarget
      .querySelector<HTMLElement>(`[data-choose="${CSS.escape(next.key)}"]`)
      ?.focus()
  }
  return (
    <WorkWindow
      open={open}
      testId={testId}
      width={width}
      title={title}
      {...(read ? { onBack: () => setInto(false) } : {})}
      about={
        hand ? undefined : (
          <div {...stylex.props(styles.tools)}>
            {seek !== undefined && <div {...stylex.props(styles.seek)}>{seek}</div>}
            {filter}
          </div>
        )
      }
      onClose={onClose}
    >
      {hand && !read && (seek !== undefined || filter !== undefined) && (
        <div {...stylex.props(styles.strip)}>
          {seek !== undefined && <div {...stylex.props(styles.stripSeek)}>{seek}</div>}
          {filter}
        </div>
      )}
      <WorkBody
        first={{
          name: label,
          width: 336,
          away: read,
          body: (
            <div
              role="radiogroup"
              aria-label={label}
              onKeyDown={onKeys}
              {...stylex.props(styles.list)}
            >
              {lines.map(({ key, name, tag, says, tick }, index) => {
                const on = key === at
                const line = (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on || (index === 0 && !lines.some((one) => one.key === at)) ? 0 : -1}
                    data-choose={key}
                    onClick={() => {
                      onLook(key)
                      setInto(true)
                    }}
                    {...stylex.props(
                      styles.line,
                      on && styles.lineOn,
                      tick !== undefined && styles.besideTick,
                    )}
                  >
                    <span {...stylex.props(styles.first)}>
                      <span {...stylex.props(styles.name)}>{name}</span>
                      {tag !== undefined && <ChooseTag>{tag}</ChooseTag>}
                    </span>
                    {says !== undefined && <span {...stylex.props(styles.says)}>{says}</span>}
                  </button>
                )
                return tick === undefined ? (
                  line
                ) : (
                  <div key={key} {...stylex.props(styles.ticked)}>
                    <span {...stylex.props(styles.tick)}>
                      <Checkbox
                        aria-label={tick.label}
                        checked={tick.on}
                        disabled={tick.disabled === true}
                        onCheckedChange={tick.onTurn}
                      />
                    </span>
                    {line}
                  </div>
                )
              })}
              {lines.length === 0 && <div {...stylex.props(styles.none)}>{none}</div>}
              {after}
            </div>
          ),
        }}
        second={{
          name: detail,
          away: hand && !read,
          body: bare ? (
            children
          ) : (
            <div key={at} tabIndex={-1} {...stylex.props(styles.detail)}>
              {children}
            </div>
          ),
        }}
        foot={hand && !read ? null : foot}
        onClose={onClose}
      />
    </WorkWindow>
  )
}
