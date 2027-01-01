'use client'

import { createContext, type ReactNode, use, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, ChevronDownIcon, ChevronUpIcon, XIcon } from 'lucide-react'
import { AtWidth } from './at-width.tsx'
import { useIsMobile } from '../hooks/use-mobile.ts'
import { Button } from './button.tsx'
import { AmongColumns } from './folio/body.tsx'
import { FolioTabs } from './folio/head.tsx'
import { PartsHeld } from './folio/parts.tsx'
import { Sheet, SheetContent, SheetTitle } from './sheet.tsx'
import { Tabs } from './tabs.tsx'
import { usePressedFocus } from '../hooks/use-pressed-focus.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { layout } from '../theme/layout.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'
import { useSlidingMark } from '../hooks/use-sliding-mark.ts'
import * as m from '@qualy/web-i18n/messages'

// The drawer one thing is read in beside the list it stands in: what it is
// and how it stands at the top, what it consists of on the left, what is going
// on with it on the right, and what may be done about it at the foot.
//
// Always the same size, whatever it holds, so that going from one to the next
// moves nothing but the words. On a phone the two halves take turns, and it is
// the whole screen, or most of it where it stands over a list.
//
// The frame and what stands in it are told apart, because one drawer may show
// two things after another: somebody, and one of their claims.
//
// A side is drawn out of sight as soon as somebody seems about to open it, and
// stays once it was open: what it reads is there by the press, and coming back
// to it finds it as it was left.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const settle = stylex.keyframes({ from: { opacity: 0.2 } })

const styles = stylex.create({
  panel: {
    // the widget gives a drawer its width as the basis of a flex item
    flexBasis: { default: 'min(928px, 100%)', [breakpoints.phone]: '100%' },
    width: { default: 'min(928px, 100%)', [breakpoints.phone]: '100%' },
    maxWidth: '100%',
    height: '100dvh',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation3,
  },
  narrow: {
    flexBasis: { default: 'min(600px, 100%)', [breakpoints.phone]: '100%' },
    width: { default: 'min(600px, 100%)', [breakpoints.phone]: '100%' },
  },
  // another of these opens over it, and an edge of it stays in sight beneath
  under: {
    flexBasis: { default: 'min(1000px, 100%)', [breakpoints.phone]: '100%' },
    width: { default: 'min(1000px, 100%)', [breakpoints.phone]: '100%' },
  },
  head: {
    flexShrink: 0,
    paddingBlockStart: { default: 14, [breakpoints.phone]: 8 },
    paddingBlockEnd: { default: 20, [breakpoints.phone]: 0 },
    paddingInlineStart: { default: 32, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 18, [breakpoints.phone]: 8 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  // on a phone the tabs make its end; without them it has one of its own
  headAlone: { paddingBlockEnd: { default: 20, [breakpoints.phone]: 14 } },
  // its sides make its end, whatever it is read on
  headSided: { paddingBlockEnd: 0 },
  sides: { display: 'flex', marginBlockStart: { default: 8, [breakpoints.phone]: 4 } },
  // a side of its own has the whole width, scrolls by itself and keeps its foot
  side: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    overflowY: { default: 'hidden', [breakpoints.phone]: 'auto' },
    overscrollBehaviorY: 'contain',
    outline: 'none',
    // begins again each time it comes into sight
    animationName: { default: settle, [REDUCE]: 'none' },
    animationDuration: '160ms',
    animationTimingFunction: 'ease-out',
  },
  sideAway: { display: 'none' },
  // the way back to what this was opened from, before what it is about
  up: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    minHeight: { default: 28, [breakpoints.phone]: 44 },
    marginInlineStart: -6,
    paddingInline: 6,
    borderRadius: 7,
    fontWeight: 500,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  upGlyph: { width: 15, height: 15 },
  upRule: {
    flexShrink: 0,
    width: 1,
    height: 14,
    marginInlineStart: 4,
    marginInlineEnd: 8,
    backgroundColor: tokens.border,
  },
  bar: {
    display: 'flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 4,
  },
  path: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  place: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    paddingInlineStart: 12,
    paddingInlineEnd: 6,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  key: {
    width: { default: 32, [breakpoints.phone]: 44 },
    height: { default: 32, [breakpoints.phone]: 44 },
    flexShrink: 0,
  },
  glyph: { width: 17, height: 17 },
  names: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 18,
    rowGap: 14,
    marginBlockStart: 6,
  },
  titleSeat: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  title: {
    fontSize: { default: 20, [breakpoints.phone]: 19 },
    lineHeight: { default: '28px', [breakpoints.phone]: '27px' },
    fontWeight: 600,
    letterSpacing: '-0.015em',
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  // from below, for whoever reads it over a list: a strip of the list stays
  // in sight, and the way back is the strip, the key or a pull
  risen: {
    // the width is the sheet's there, and what it takes of the row is its height
    flexBasis: 'auto',
    height: '91dvh',
    borderStartStartRadius: 18,
    borderStartEndRadius: 18,
  },
  risenUnder: { height: '94dvh' },
  grab: { flexShrink: 0, touchAction: 'none' },
  grabBar: { display: 'grid', height: 18, placeItems: 'center' },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  standing: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
    fontSize: 14,
    lineHeight: '22px',
  },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: { default: 30, [breakpoints.phone]: 26 },
    rowGap: 8,
    margin: 0,
    // on the last line of what stands beside them, however many lines that has
    alignSelf: 'flex-end',
    paddingInlineEnd: 6,
    // under the name on a phone, level with where the name begins
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
  },
  factName: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  factValue: {
    margin: 0,
    fontSize: 15,
    lineHeight: '24px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  factDue: { color: tokens.warningForeground },
  factLess: { color: tokens.danger },
  tabs: {
    position: 'relative',
    isolation: 'isolate',
    display: 'flex',
    gap: 24,
    marginBlockStart: 12,
  },
  tab: {
    height: 44,
    padding: 0,
    fontSize: 15,
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  tabCount: { marginInlineStart: 6, fontWeight: 400, color: tokens.mutedForeground },
  tabOpen: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: {
      default: `inset 0 -2px 0 ${tokens.foreground}`,
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  halves: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  filed: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockStart: { default: 6, [breakpoints.phone]: 4 },
    paddingBlockEnd: { default: 28, [breakpoints.phone]: 24 },
    paddingInline: { default: 32, [breakpoints.phone]: layout.pageGutter },
  },
  trail: {
    boxSizing: 'border-box',
    width: { default: 324, [breakpoints.phone]: '100%' },
    flexShrink: 0,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockStart: { default: 14, [breakpoints.phone]: 12 },
    paddingBlockEnd: 24,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    backgroundColor: { default: tokens.background, [breakpoints.phone]: tokens.surface },
    borderInlineStartWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
  },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 6,
    boxSizing: 'border-box',
    minHeight: 60,
    paddingBlockStart: 11,
    paddingBlockEnd: { default: 11, [breakpoints.phone]: 'max(11px, env(safe-area-inset-bottom))' },
    paddingInlineStart: { default: 32, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
})

/** whether the frame came from below, over the list it belongs to */
const Risen = createContext(false)

/** where a letter is a letter, or belongs to what has just been opened */
const WRITES =
  'input:not([type="radio"]):not([type="checkbox"]), textarea, select, [contenteditable], [role="menu"], [role="listbox"], [data-slot="popover-content"]'

/** J and K go along the list it was opened from, as they do on the bench */
const useWalkKeys = (place: SheetPlace | null) => {
  const head = useRef<HTMLElement | null>(null)
  const now = useRef(place)
  now.current = place
  const letGo = usePressedFocus()
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const step = event.key.toLowerCase() === 'j' ? 1 : event.key.toLowerCase() === 'k' ? -1 : 0
      const seat = now.current
      if (step === 0 || seat === null || seat.of < 2 || event.defaultPrevented) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return
      const own = head.current
      // something is being written, or something else lies over it
      if (own === null || own.closest('[inert]') !== null) return
      if (event.target instanceof Element && event.target.closest(WRITES) !== null) return
      event.preventDefault()
      letGo()
      if (step === 1) seat.onNext()
      else seat.onPrevious()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [letGo])
  return head
}

/** the drawer itself, from the side at a desk and from below in the hand */
export function DetailFrame({
  open,
  onClose,
  rises = false,
  narrow = false,
  under = false,
  over = false,
  children,
  ...marks
}: {
  open: boolean
  onClose: () => void
  /** on a phone it comes from below over the list it belongs to, instead of taking the whole screen */
  rises?: boolean
  /** what stands in it has one half, and takes less room */
  narrow?: boolean
  /** what is opened from it stands over it in a drawer of the usual width */
  under?: boolean
  /** it stands over such a one */
  over?: boolean
  children: ReactNode
  'data-testid': string
  [mark: `data-${string}`]: string | undefined
}) {
  const risen = useIsMobile() && rises
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={risen ? 'bottom' : 'right'}
        showCloseButton={false}
        // nothing in it is singled out: it was opened to be read
        restfulFocus
        over={over}
        {...marks}
        xstyle={[
          styles.panel,
          narrow && styles.narrow,
          under && styles.under,
          risen && styles.risen,
          risen && under && styles.risenUnder,
        ]}
      >
        <Risen value={risen}>{children}</Risen>
      </SheetContent>
    </Sheet>
  )
}

export interface SheetFact {
  readonly name: string
  readonly value: ReactNode
  /** said louder: little time is left, or points are taken away */
  readonly tone?: 'due' | 'less' | undefined
}

/** where it stands in the list it was opened from, and the way along that */
export interface SheetPlace {
  readonly at: number
  readonly of: number
  readonly onPrevious: () => void
  readonly onNext: () => void
}

/** one half of it, and what it is called where the halves take turns */
export interface SheetHalf {
  readonly name: string
  readonly count?: number | undefined
  readonly content: ReactNode
}

/**
 * One more side of it, beside what it is at a glance: under a tab of its own,
 * with the whole width to itself. As many as there are, and whoever keeps
 * something about it may have one.
 */
export interface SheetSide {
  readonly id: string
  readonly name: string
  readonly content: ReactNode
}

/** the tab of what it is at a glance */
const GLANCE = 'glance'

export function DetailFace({
  id,
  label,
  path,
  up,
  title,
  ring,
  standing,
  facts,
  place,
  walk,
  main,
  aside,
  sides = [],
  side,
  onSide,
  foot,
  footLabel,
  onClose,
}: {
  /** what it is, for the halves to start from the top at the next one */
  id: string
  /** what its two halves are halves of, for whoever hears them */
  label: string
  /** where it belongs, outermost first */
  path: string
  /** what it was opened from inside this very drawer, and the way back there */
  up?: { readonly name: string; readonly onUp: () => void } | undefined
  title: ReactNode
  /** a drawing of how it stands, before its name */
  ring?: ReactNode
  /** how it stands and whose it is, on the line under its name */
  standing: ReactNode
  facts: readonly SheetFact[]
  place: SheetPlace | null
  /** what the keys to the one before and the next are called */
  walk: { readonly previous: string; readonly next: string }
  main: SheetHalf
  /**
   * None where there is nothing beside it to tell. With `sides` it is a few
   * lines of each of them, and a phone, which has their tabs, leaves it out.
   */
  aside: SheetHalf | null
  sides?: readonly SheetSide[]
  /** the side that is open; anything else is `main` */
  side?: string | undefined
  /** told the side that is asked for, and null for `main` */
  onSide?: (id: string | null) => void
  foot?: ReactNode
  footLabel?: string
  onClose: () => void
}) {
  const risen = use(Risen)
  const head = useWalkKeys(place)
  const tabs = useRef<HTMLDivElement | null>(null)
  useSlidingMark(tabs)
  const [half, setHalf] = useState<'main' | 'aside'>('main')
  const mainAt = useRef<HTMLDivElement | null>(null)
  const asideAt = useRef<HTMLElement | null>(null)
  useEffect(() => {
    setHalf('main')
    mainAt.current?.scrollTo?.({ top: 0 })
    asideAt.current?.scrollTo?.({ top: 0 })
  }, [id])
  const sided = sides.length > 0
  const open = sides.find((one) => one.id === side)
  /** the sides that are drawn whether or not they are open, and of which thing */
  const [near, setNear] = useState<{ readonly of: string; readonly sides: readonly string[] }>({
    of: id,
    sides: [],
  })
  const drawn = near.of === id ? near.sides : []
  const draw = (value: string) => {
    if (value === GLANCE || drawn.includes(value)) return
    setNear({ of: id, sides: [...drawn, value] })
  }
  const openId = open?.id
  useEffect(() => {
    if (openId !== undefined) draw(openId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, openId])
  const mainHalf = (
    <div ref={mainAt} tabIndex={-1} data-half="main" {...stylex.props(styles.filed)}>
      <PartsHeld value={true}>{main.content}</PartsHeld>
    </div>
  )
  const asideHalf = aside !== null && (
    <aside ref={asideAt} aria-label={aside.name} data-half="aside" {...stylex.props(styles.trail)}>
      {aside.content}
    </aside>
  )
  return (
    <>
      <header
        ref={head}
        {...(risen ? { 'data-sheet-grab': '' } : {})}
        {...stylex.props(
          styles.head,
          aside === null && styles.headAlone,
          sided && styles.headSided,
          risen && styles.grab,
        )}
      >
        {risen && (
          <span aria-hidden {...stylex.props(styles.grabBar)}>
            <span {...stylex.props(styles.handle)} />
          </span>
        )}
        <div {...stylex.props(styles.bar)}>
          {up !== undefined && (
            <>
              <button
                type="button"
                data-testid="sheet-up"
                onClick={up.onUp}
                {...stylex.props(styles.up)}
              >
                <ArrowLeftIcon aria-hidden {...stylex.props(styles.upGlyph)} />
                {up.name}
              </button>
              <span aria-hidden {...stylex.props(styles.upRule)} />
            </>
          )}
          <span title={path} {...stylex.props(styles.path)}>
            {path}
          </span>
          <span {...stylex.props(styles.place)}>
            {place === null || place.of < 2 ? null : m.drawer_place({ at: place.at, of: place.of })}
          </span>
          {place !== null && place.of > 1 && (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={walk.previous}
                title={m.drawer_withKey({ name: walk.previous, key: 'K' })}
                onClick={place.onPrevious}
                className={stylex.props(styles.key).className}
              >
                <ChevronUpIcon aria-hidden {...stylex.props(styles.glyph)} />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={walk.next}
                title={m.drawer_withKey({ name: walk.next, key: 'J' })}
                onClick={place.onNext}
                className={stylex.props(styles.key).className}
              >
                <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.action_close()}
            onClick={onClose}
            className={stylex.props(styles.key).className}
          >
            <XIcon aria-hidden {...stylex.props(styles.glyph)} />
          </Button>
        </div>
        <div {...stylex.props(styles.names)}>
          {ring}
          <div {...stylex.props(styles.titleSeat)}>
            <SheetTitle className={stylex.props(styles.title).className}>{title}</SheetTitle>
            <div {...stylex.props(styles.standing)}>{standing}</div>
          </div>
          {facts.length > 0 && (
            <dl {...stylex.props(styles.facts)}>
              {facts.map((fact) => (
                <div key={fact.name}>
                  <dt {...stylex.props(styles.factName)}>{fact.name}</dt>
                  <dd
                    {...stylex.props(
                      styles.factValue,
                      fact.tone === 'due' && styles.factDue,
                      fact.tone === 'less' && styles.factLess,
                    )}
                  >
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {sided && (
          <Tabs
            value={open?.id ?? GLANCE}
            onValueChange={(next) => onSide?.(next === GLANCE ? null : next)}
          >
            <div {...stylex.props(styles.sides)}>
              <FolioTabs
                label={label}
                chosen={open?.id ?? GLANCE}
                tabs={[
                  { value: GLANCE, name: main.name },
                  ...sides.map(({ id: value, name }) => ({ value, name })),
                ]}
                onAhead={draw}
              />
            </div>
          </Tabs>
        )}
        {aside !== null && !sided && (
          <AtWidth below={768}>
            <div ref={tabs} role="tablist" aria-label={label} {...stylex.props(styles.tabs)}>
              {(['main', 'aside'] as const).map((one) => {
                const { name, count } = one === 'main' ? main : aside
                return (
                  <button
                    key={one}
                    type="button"
                    role="tab"
                    aria-selected={half === one}
                    onClick={() => setHalf(one)}
                    {...stylex.props(styles.tab, half === one && styles.tabOpen)}
                  >
                    {name}
                    {count !== undefined && count > 0 && (
                      <span {...stylex.props(styles.tabCount)}>{m.drawer_many({ count })}</span>
                    )}
                  </button>
                )
              })}
            </div>
          </AtWidth>
        )}
      </header>
      {sides.map(
        (one) =>
          (one === open || drawn.includes(one.id)) && (
            <div
              // the same side of another one is read from its beginning
              key={`${id} ${one.id}`}
              tabIndex={-1}
              data-side={one.id}
              {...stylex.props(styles.side, one !== open && styles.sideAway)}
            >
              <AmongColumns value={true}>{one.content}</AmongColumns>
            </div>
          ),
      )}
      {open === undefined && (
        <>
          <AtWidth from={768}>
            <div {...stylex.props(styles.halves)}>
              {mainHalf}
              {asideHalf}
            </div>
          </AtWidth>
          <AtWidth below={768}>
            <div {...stylex.props(styles.halves)}>
              {half === 'main' || aside === null || sided ? mainHalf : asideHalf}
            </div>
          </AtWidth>
        </>
      )}
      {open === undefined && foot !== undefined && foot !== null && foot !== false && (
        <footer data-testid={footLabel} {...stylex.props(styles.foot)}>
          {foot}
        </footer>
      )}
    </>
  )
}
