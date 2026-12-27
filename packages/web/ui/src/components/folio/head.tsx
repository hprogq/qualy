'use client'

import { createContext, type ReactNode, use, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronLeftIcon, TriangleAlertIcon } from 'lucide-react'

import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { useAhead } from '../../hooks/use-ahead.ts'
import { layout } from '../../theme/layout.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { AtWidth } from '../at-width.tsx'
import { Button } from '../button.tsx'
import { Bone } from '../outline/bone.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../popover.tsx'
import { TabsList, TabsTrigger } from '../tabs.tsx'
import { useFolio } from './folio.tsx'
import { folio as at } from './widths.stylex.ts'

// The head of a sheet: what is open, what may be done with all of it, and
// the ways of narrowing it - each on a line of its own, so that nothing moves
// when a filter is on or a longer name is open.
//
// Where the contents do not stand beside the sheet, the name of what is open
// is followed by the key that brings them back. On a phone the head says the
// page's own name instead, and what is open is the key itself.

const styles = stylex.create({
  head: {
    position: 'relative',
    zIndex: 3,
    flexShrink: 0,
    paddingBlockStart: { default: 18, [breakpoints.phone]: 16 },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  // a head with nothing under it closes itself
  headAbove: { display: { default: null, [breakpoints.phone]: 'none' } },
  ruled: {
    paddingBlockEnd: { default: 15, [breakpoints.phone]: 12 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    // the keys stay where they are on every page: what stands over the name
    // moves the name alone
    alignItems: 'flex-start',
    columnGap: 12,
    rowGap: 10,
  },
  named: {
    // what is said beside the name says less where there is less room for it
    containerType: { default: 'inline-size', [breakpoints.phone]: 'normal' },
    containerName: 'folio-name',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 160, [breakpoints.phone]: 'auto' },
  },
  crumb: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  title: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    minWidth: 0,
    alignItems: 'center',
    // the name comes first: what is said beside it goes under it where the two
    // do not fit
    flexWrap: 'wrap',
    columnGap: 14,
  },
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 22,
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  note: {
    minWidth: 0,
    maxWidth: '100%',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  bringBack: { marginInlineStart: -8, display: { default: 'none', [at.narrow]: 'inline-grid' } },
  glyph: { width: 17, height: 17 },
  // the page's own name, which the shell does not say on a phone
  page: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
  },
  // A page under another begins with the way back and its name, in the place a
  // phone has the bar of the product in elsewhere, and keeps them there.
  level: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 4,
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    height: 52,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.background,
  },
  underName: { fontSize: 18, lineHeight: '26px', letterSpacing: '-0.01em' },
  // the way back, its arrow at the page's own margin
  back: {
    display: 'grid',
    width: 40,
    height: 44,
    flexShrink: 0,
    placeItems: 'center start',
    marginInlineStart: -5,
    marginInlineEnd: -20,
    borderRadius: tokens.radiusMd,
    color: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  backGlyph: { width: 24, height: 24 },
  pageName: {
    flexShrink: 0,
    fontSize: 22,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  choice: {
    display: 'flex',
    minWidth: 0,
    height: 44,
    marginInlineStart: 'auto',
    marginInlineEnd: -6,
    alignItems: 'center',
    gap: 5,
    paddingInline: 6,
    borderRadius: tokens.radiusMd,
    fontSize: 15,
    fontWeight: 500,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  choiceName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  choiceGlyph: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  tools: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
  },
  under: { marginBlockStart: 12 },
  // in the hand how it stands is said beside the keys, which are at the far end
  stands: { marginInlineEnd: 'auto', fontSize: 14 },
  // ---- a line across the sheet ----
  line: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  spacer: { flexGrow: 1 },
  keyWaits: {
    height: { default: 36, [breakpoints.phone]: 40 },
    borderRadius: tokens.radiusMd,
  },
  tabList: { alignSelf: 'stretch', gap: { default: 26, [breakpoints.phone]: 20 } },
  tab: { height: 50, paddingInline: 0, fontWeight: 400 },
  tabChosen: { fontWeight: 600 },
  tabCount: {
    boxSizing: 'border-box',
    marginInlineStart: 7,
    minWidth: 20,
    paddingInline: 6,
    borderRadius: 10,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  // something there waits on whoever is reading
  tabCountDue: {
    // mixed into paper rather than laid over whatever is under it: a phone's
    // page is a shade darker, and took the words with it
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 22%, ${tokens.surface})`,
    color: tokens.warningForeground,
  },
  // ---- a word that something needs doing ----
  notice: {
    display: 'inline-flex',
    height: { default: 30, [breakpoints.phone]: 40 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingInline: 10,
    borderRadius: 15,
    fontSize: 13,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.warning} 13%, ${tokens.surface})`,
      ':hover': `color-mix(in oklab, ${tokens.warning} 22%, ${tokens.surface})`,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  noticeGlyph: { width: 14, height: 14, flexShrink: 0 },
  told: { gap: 0, padding: 0 },
  toldOne: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 8,
    paddingBlock: 13,
    paddingInline: 16,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
    textWrap: 'pretty',
  },
})

/**
 * The way back a page on a phone has before its name, given by whatever stands
 * around the page: a link to where it is reached from, handed what is written
 * on it. There is none where the page is not under another.
 */
export const FolioBack = createContext<
  ((key: { readonly className: string; readonly children: ReactNode }) => ReactNode) | null
>(null)

/**
 * The name of what is open, with what may be done about it.
 *
 * `page` is what the contents beside the sheet are headed with; a phone, which
 * has no contents beside it, says it here, and `onChoose` opens them there.
 */
export function FolioHead({
  page,
  title,
  crumb,
  note,
  standing,
  tools,
  onChoose,
  chooseLabel,
  contentsLabel,
  ruled = false,
  children,
}: {
  page: ReactNode
  title: ReactNode
  /** what it belongs to, above its name */
  crumb?: ReactNode
  /** a few words after the name, which a phone has no room for */
  note?: ReactNode
  /** how it stands, after the name; a phone says it beside the keys */
  standing?: ReactNode
  /** the field that searches and the keys that act on all of it */
  tools?: ReactNode
  /** opens the contents on a phone, where they come from below */
  onChoose?: () => void
  /** what the phone's key does, for a reader who cannot see where it stands */
  chooseLabel?: string
  /** what the key that brings the contents back does */
  contentsLabel?: string
  /** the head is all there is above the body: it draws the rule itself */
  ruled?: boolean
  /** lines under the name: chips, a strip, what a filter left */
  children?: ReactNode
}) {
  const { over, setOver, contentsId, choose } = useFolio()
  const opens = onChoose ?? choose
  const back = use(FolioBack)
  const name = (
    <>
      {back?.({
        className: stylex.props(styles.back).className ?? '',
        children: <ChevronLeftIcon aria-hidden {...stylex.props(styles.backGlyph)} />,
      })}
      <h1 {...stylex.props(styles.pageName, back !== null && styles.underName)}>{page}</h1>
      {opens !== undefined && (
        <button
          type="button"
          aria-label={chooseLabel ?? contentsLabel}
          onClick={opens}
          {...stylex.props(styles.choice)}
        >
          <span {...stylex.props(styles.choiceName)}>{title}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.choiceGlyph)} />
        </button>
      )}
    </>
  )
  const bare = tools === undefined && standing === undefined && !children
  const head = (
    <header
      data-slot="folio-head"
      {...stylex.props(
        styles.head,
        ruled && styles.ruled,
        // all there was of it in the hand is at the top of the page
        back !== null && bare && styles.headAbove,
      )}
    >
      {back === null && <div {...stylex.props(styles.page)}>{name}</div>}
      <div {...stylex.props(styles.row)}>
        <div {...stylex.props(styles.named)}>
          {crumb !== undefined && <div {...stylex.props(styles.crumb)}>{crumb}</div>}
          <div {...stylex.props(styles.title)}>
            <h2 {...stylex.props(styles.words)}>{title}</h2>
            {contentsLabel !== undefined && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={contentsLabel}
                aria-expanded={over}
                aria-controls={contentsId}
                onClick={() => setOver(!over)}
                className={stylex.props(styles.bringBack).className}
              >
                <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
              </Button>
            )}
            {standing !== undefined && <AtWidth from={768}>{standing}</AtWidth>}
            {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
          </div>
        </div>
        {(tools !== undefined || standing !== undefined) && (
          <div {...stylex.props(styles.tools)}>
            {standing !== undefined && (
              <AtWidth below={768}>
                <span {...stylex.props(styles.stands)}>{standing}</span>
              </AtWidth>
            )}
            {tools}
          </div>
        )}
      </div>
      {children !== undefined && children !== false && (
        <div {...stylex.props(styles.under)}>{children}</div>
      )}
    </header>
  )
  if (back === null) return head
  return (
    <>
      <div data-slot="folio-under" {...stylex.props(styles.level)}>
        {name}
      </div>
      {head}
    </>
  )
}

/** a line across the sheet: its tabs, and what goes with the open one */
export function FolioLine({
  children,
  tail,
  xstyle,
}: {
  children?: ReactNode
  /** what stands at the far end */
  tail?: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <div data-slot="folio-line-across" {...stylex.props(styles.line, xstyle)}>
      {children}
      <span {...stylex.props(styles.spacer)} />
      {tail}
    </div>
  )
}

/**
 * The tabs of a sheet, to stand inside `Tabs` and a `FolioLine`.
 *
 * A count is drawn only where there is something to count: a nought beside
 * every tab is a row of noughts to read past.
 */
export function FolioTabs({
  tabs,
  chosen,
  label,
  onAhead,
}: {
  tabs: readonly {
    readonly value: string
    readonly name: ReactNode
    readonly count?: number | undefined
    /** the count is of things that wait on whoever is reading */
    readonly due?: boolean
  }[]
  chosen: string
  label: string
  /** somebody seems about to open one: what it shows can be read by then */
  onAhead?: ((value: string) => void) | undefined
}) {
  const ahead = useAhead('data-tab', onAhead)
  return (
    <TabsList aria-label={label} xstyle={styles.tabList} {...ahead}>
      {tabs.map((tab) => (
        <TabsTrigger
          key={tab.value}
          value={tab.value}
          data-tab={tab.value}
          xstyle={[styles.tab, tab.value === chosen && styles.tabChosen]}
        >
          {tab.name}
          {tab.count !== undefined && tab.count > 0 && (
            <span {...stylex.props(styles.tabCount, tab.due === true && styles.tabCountDue)}>
              {tab.count}
            </span>
          )}
        </TabsTrigger>
      ))}
    </TabsList>
  )
}

/**
 * That something needs doing: a word on a line that is there anyway, and a
 * press away what it is and the way to it. It takes no line of its own, so a
 * list is as long with it as without.
 */
export function FolioNotice({
  label,
  notices,
}: {
  /** the shortest that says what the matter is */
  label: string
  notices: readonly {
    readonly key: string
    readonly says: ReactNode
    readonly act?: { readonly name: string; readonly go: () => void } | undefined
  }[]
}) {
  const [open, setOpen] = useState(false)
  if (notices.length === 0) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" data-slot="folio-notice" {...stylex.props(styles.notice)}>
          <TriangleAlertIcon aria-hidden {...stylex.props(styles.noticeGlyph)} />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" width={300} aria-label={label} xstyle={styles.told}>
        {notices.map(({ key, says, act }) => (
          <div key={key} data-testid="folio-notice-told" {...stylex.props(styles.toldOne)}>
            {says}
            {act !== undefined && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  act.go()
                }}
              >
                {act.name}
              </Button>
            )}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
}

/**
 * The room of a key that most who come here have, for as long as nobody knows
 * whether this reader does: on a phone the keys are a row of their own, and
 * everything under it went down by one when they came.
 */
export function KeyWaits({ w = 104 }: { w?: number }) {
  return <Bone w={w} h={36} xstyle={styles.keyWaits} />
}
