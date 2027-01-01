import type { ReactElement, ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpRightIcon } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, usePageAvailable } from '@qualy/web-runtime'

// What stands behind a name that may be looked at in more than one way: what
// it is, the little there is to say of it, and the ways on from it, each
// said before it is taken.

const styles = stylex.create({
  card: { gap: 0, padding: 0, overflow: 'hidden' },
  head: { paddingBlock: '14px 12px', paddingInline: 16, outline: 'none' },
  role: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  name: { fontSize: 16, lineHeight: '24px', fontWeight: 600, overflowWrap: 'anywhere' },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 4,
    margin: 0,
    marginBlockStart: 6,
    fontSize: 13,
    lineHeight: '20px',
  },
  fact: { color: tokens.mutedForeground },
  value: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    columnGap: 8,
    margin: 0,
    overflowWrap: 'anywhere',
    fontVariantNumeric: 'tabular-nums',
  },
  ways: {
    display: 'flex',
    flexDirection: 'column',
    padding: 6,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  way: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingInline: 10,
    borderRadius: 8,
    fontSize: 14,
    textAlign: 'start',
    color: tokens.foreground,
    textDecorationLine: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  says: { minWidth: 0, flexGrow: 1 },
  // how many there are there, before it is gone to
  figure: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  danger: {
    color: tokens.danger,
    backgroundColor: { default: 'transparent', ':hover': tokens.dangerSurface },
  },
  note: {
    marginBlockStart: 6,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.warningForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

export interface WayFact {
  readonly name: string
  readonly says: ReactNode
}

/** the key somebody presses, and the window behind it */
export function Ways({
  open,
  onOpenChange,
  trigger,
  role,
  name,
  facts,
  note,
  offset,
  children,
  deeds,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: ReactElement
  /** what it is to what its name stands beside */
  role?: string | undefined
  name: string
  facts: readonly WayFact[]
  /** something about it that wants to be seen to */
  note?: string | undefined
  /** how far from what was pressed it opens, where that is only a point */
  offset?: number
  /** the ways on; none where there are none */
  children?: ReactNode
  /** what may be done with it, under the ways on */
  deeds?: ReactNode
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        width={252}
        {...(offset === undefined ? {} : { sideOffset: offset })}
        aria-label={name}
        xstyle={styles.card}
      >
        {/* the focus rests on what it is, and not on the first of the ways */}
        <div tabIndex={-1} data-autofocus {...stylex.props(styles.head)}>
          {role !== undefined && <div {...stylex.props(styles.role)}>{role}</div>}
          <div {...stylex.props(styles.name)}>{name}</div>
          {facts.length > 0 && (
            <dl {...stylex.props(styles.facts)}>
              {facts.map((fact) => (
                <div key={fact.name} style={{ display: 'contents' }}>
                  <dt {...stylex.props(styles.fact)}>{fact.name}</dt>
                  <dd {...stylex.props(styles.value)}>{fact.says}</dd>
                </div>
              ))}
            </dl>
          )}
          {note !== undefined && <p {...stylex.props(styles.note)}>{note}</p>}
        </div>
        {children !== undefined && <div {...stylex.props(styles.ways)}>{children}</div>}
        {deeds !== undefined && <div {...stylex.props(styles.ways)}>{deeds}</div>}
      </PopoverContent>
    </Popover>
  )
}

/** another page about it; no way at all where the reader does not have that page */
export function WayLink({
  page,
  params,
  search,
  figure,
  children,
  onGone,
}: {
  page: `${string}/${string}`
  params?: Record<string, string>
  search?: Record<string, string>
  /** how many of whatever it is about there are on that page */
  figure?: ReactNode
  children: ReactNode
  onGone: () => void
}) {
  if (!usePageAvailable(page)) return null
  return (
    <PageLink
      page={page}
      params={params}
      {...(search === undefined ? {} : { search })}
      onClick={onGone}
      className={stylex.props(styles.way).className}
    >
      <span {...stylex.props(styles.says)}>{children}</span>
      {figure !== undefined && <span {...stylex.props(styles.figure)}>{figure}</span>}
      <ArrowUpRightIcon aria-hidden {...stylex.props(styles.glyph)} />
    </PageLink>
  )
}

/** something the page itself does with it */
export const WayKey = ({
  onPick,
  danger = false,
  children,
}: {
  onPick: () => void
  /** it takes something away */
  danger?: boolean
  children: ReactNode
}) => (
  <button type="button" onClick={onPick} {...stylex.props(styles.way, danger && styles.danger)}>
    {children}
  </button>
)
