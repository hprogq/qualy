import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { RotateCcwIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useFinePointer } from '../pointer.ts'
import { goTo, nudge } from './focus.ts'
import type { WindowSpot } from './use-spot.ts'
import * as m from '#messages'

// The window a decision is said in. It stands over the desk without shutting
// it: the claim and its papers stay in sight and in reach. It comes out of the
// key it was asked for with, at that end of the foot, and can be taken aside
// by its head, where the next one of that end opens as well. In the hand it
// comes up from below and has the page to itself.

const comeOut = stylex.keyframes({ from: { opacity: 0, scale: '0.965' } })

const styles = stylex.create({
  window: {
    position: 'absolute',
    zIndex: 8,
    insetBlockEnd: 72,
    boxSizing: 'border-box',
    display: 'flex',
    width: 384,
    maxHeight: 'calc(100% - 88px)',
    flexDirection: 'column',
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceElevated,
    boxShadow: tokens.elevation3,
    outline: 'none',
    animationName: { default: comeOut, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '180ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  },
  start: { insetInlineStart: 8, transformOrigin: '72px calc(100% + 40px)' },
  end: { insetInlineEnd: 8, transformOrigin: 'calc(100% - 100px) calc(100% + 40px)' },
  gliding: {
    transitionProperty: { default: 'translate', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '260ms',
    transitionTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  },
  at: (x: number, y: number) => ({ translate: `${String(x)}px ${String(y)}px` }),
  head: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'flex-start',
    gap: 2,
    paddingBlockStart: 18,
    paddingInlineStart: 22,
    paddingInlineEnd: 14,
  },
  taken: { cursor: 'move', touchAction: 'none', userSelect: 'none' },
  names: { minWidth: 0, flexGrow: 1 },
  title: {
    margin: 0,
    fontSize: 18,
    lineHeight: '26px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
  },
  about: {
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  body: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    flexDirection: 'column',
    gap: 16,
    paddingBlockStart: 14,
    paddingBlockEnd: 4,
    paddingInline: 22,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    fontSize: 14,
    lineHeight: '22px',
  },
  foot: {
    display: 'flex',
    flexShrink: 0,
    justifyContent: 'flex-end',
    gap: 8,
    paddingBlockStart: 14,
    paddingBlockEnd: 18,
    paddingInline: 22,
  },
  key: { height: 38, gap: 8 },
  // ---- in the hand ----
  sheet: { maxHeight: '88dvh', borderStartStartRadius: 18, borderStartEndRadius: 18 },
  sheetHead: { paddingBlockStart: 16, paddingInlineStart: 20, paddingInlineEnd: 8 },
  sheetBody: { paddingInline: 20, paddingBlockEnd: 8, fontSize: 15, lineHeight: '23px' },
  sheetFoot: {
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    paddingBlockStart: 12,
    paddingBlockEnd: 'max(14px, env(safe-area-inset-bottom))',
    paddingInline: layout.pageGutter,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  sheetCancel: { height: 48, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  sheetConfirm: { height: 48, flexGrow: 2, flexShrink: 1, flexBasis: '0%', fontSize: 16 },
  note: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
})

/** what follows from the decision, in a sentence at its end */
export function WhatFollows({ children }: { children: ReactNode }) {
  return <p {...stylex.props(styles.note)}>{children}</p>
}

export function DecisionWindow({
  title,
  about,
  act,
  confirm,
  ready,
  spot,
  first,
  owed,
  onClose,
  onConfirm,
  children,
}: {
  title: string
  /** whose claim it is about, and which */
  about: string
  /** which decision it is, for whoever looks it up in the page */
  act: string
  /** the word on the key that decides */
  confirm: string
  ready: boolean
  spot: WindowSpot
  /**
   * What is written in first, which has the keyboard as the window opens.
   * Without one the window itself has it: a digit picks a reason then,
   * instead of landing in a sentence.
   */
  first?: (() => HTMLElement | null) | undefined
  /** what is still missing where it cannot be decided yet: gone to when it is tried all the same */
  owed: () => HTMLElement | null | undefined
  onClose: () => void
  onConfirm: () => void
  children: ReactNode
}) {
  const phone = useIsBelow(768)
  const name = useId()
  const box = useRef<HTMLDivElement | null>(null)
  // a finger would have the keyboard of the screen come up over what it is about
  const fine = useFinePointer()
  const opens = useRef(first)
  useEffect(() => {
    if (phone) return
    const from = document.activeElement
    const own = box.current
    const to = fine ? opens.current?.() : null
    if (to) goTo(to)
    else if (own !== null && !own.contains(document.activeElement))
      own.focus({ preventScroll: true })
    return () => {
      const here = document.activeElement
      const inside = own?.contains(here) === true || here === document.body
      if (inside && from instanceof HTMLElement && from.isConnected)
        from.focus({ preventScroll: true })
    }
  }, [phone, fine])
  // never out of reach, however small the page is now or tall the window grew
  const { fit } = spot
  useLayoutEffect(() => {
    const own = box.current
    if (phone || own === null) return
    const again = () => fit(own)
    again()
    const watch = new ResizeObserver(again)
    watch.observe(own)
    window.addEventListener('resize', again)
    return () => {
      watch.disconnect()
      window.removeEventListener('resize', again)
    }
  }, [phone, fit])
  const send = () => {
    if (ready) return onConfirm()
    const missing = owed()
    if (missing == null) return
    goTo(missing)
    nudge(missing)
  }
  // Heard from anywhere on the bench: the last thing before deciding is often
  // a value put right on the claim beside the window.
  const sent = useRef(send)
  sent.current = send
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
      event.preventDefault()
      sent.current()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
  if (phone)
    return (
      <Sheet open onOpenChange={(next) => !next && onClose()}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          restfulFocus
          data-testid="decision"
          data-act={act}
          xstyle={styles.sheet}
        >
          <div data-sheet-grab {...stylex.props(styles.head, styles.sheetHead)}>
            <div {...stylex.props(styles.names)}>
              <SheetTitle {...stylex.props(styles.title)}>{title}</SheetTitle>
              <p {...stylex.props(styles.about)}>{about}</p>
            </div>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={commonMessages.action_close()}
              onClick={onClose}
            >
              <XIcon aria-hidden />
            </Button>
          </div>
          <div {...stylex.props(styles.body, styles.sheetBody)}>{children}</div>
          <div {...stylex.props(styles.sheetFoot)}>
            <Button
              variant="outline"
              onClick={onClose}
              className={stylex.props(styles.sheetCancel).className}
            >
              {commonMessages.action_cancel()}
            </Button>
            <Button
              disabled={!ready}
              data-testid="decide"
              onClick={send}
              className={stylex.props(styles.sheetConfirm).className}
            >
              {confirm}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    )
  return (
    <div
      ref={box}
      role="dialog"
      aria-labelledby={name}
      tabIndex={-1}
      data-testid="decision"
      data-act={act}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === 'translate')
          spot.settled()
      }}
      {...stylex.props(
        styles.window,
        styles[spot.end],
        spot.gliding && styles.gliding,
        styles.at(spot.spot.x, spot.spot.y),
      )}
    >
      <div {...spot.grip} {...stylex.props(styles.head, styles.taken)}>
        <div {...stylex.props(styles.names)}>
          <h2 id={name} {...stylex.props(styles.title)}>
            {title}
          </h2>
          <p title={about} {...stylex.props(styles.about)}>
            {about}
          </p>
        </div>
        {spot.moved && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.bench_resetSpot()}
            title={m.bench_resetSpot()}
            onClick={spot.reset}
          >
            <RotateCcwIcon aria-hidden />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={commonMessages.action_close()}
          onClick={onClose}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
      <div {...stylex.props(styles.body)}>{children}</div>
      <div {...stylex.props(styles.foot)}>
        <Button variant="outline" onClick={onClose} className={stylex.props(styles.key).className}>
          {commonMessages.action_cancel()}
          <Kbd>Esc</Kbd>
        </Button>
        <Button
          disabled={!ready}
          data-testid="decide"
          onClick={send}
          className={stylex.props(styles.key).className}
        >
          {confirm}
          <Kbd>⌘ ↵</Kbd>
        </Button>
      </div>
    </div>
  )
}
