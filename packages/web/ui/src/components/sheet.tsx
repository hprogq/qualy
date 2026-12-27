'use client'
import { action_close } from '@qualy/web-i18n/messages'

import * as React from 'react'
import { Drawer as MDrawer, FocusTrap } from '@mantine/core'

import clsx from 'clsx'
import * as stylex from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { seatOf } from '../lib/xstyle.ts'
import { seat, veil } from '../lib/veil.ts'
import { VisuallyHidden } from '../lib/visually-hidden.tsx'
import { retainInertBackground } from '../lib/inert-background.ts'
import { HeadingRank } from '../lib/heading-rank.ts'
import { useAsItWas, useExit } from '../hooks/use-exit.ts'
import { useModalLayer } from '../hooks/use-modal-layer.ts'
import { useHydrating } from '../hooks/use-hydrating.ts'
import { Button } from './button.tsx'
import { XIcon } from 'lucide-react'

// A panel sliding in from an edge, over the widget library's drawer. The
// library owns portal, focus trap, scroll lock, Escape and the slide
// transition per position; the adapter owns the product prop shape and the
// photo-viewer coexistence rule below.

interface SheetState {
  open: boolean
  setOpen: (next: boolean) => void
}
// Entrances are CSS insertion animations and exits are transitions the
// adapter drives with `data-closing`; the keyframes themselves stay in the
// stylesheet, where they are a global name shared with the dialogs.
const REDUCE = '@media (prefers-reduced-motion: reduce)'

const SLIDE_IN = {
  right: 'q-slide-in-right',
  left: 'q-slide-in-left',
  top: 'q-slide-in-top',
  bottom: 'q-slide-in-bottom',
} as const

const styles = stylex.create({
  // the veil is the family's, in lib/veil.ts; on the way out the panel
  // slides while the veil's dimming fades, and neither answers the pointer
  panelClosing: {
    transitionProperty: { default: 'transform', [REDUCE]: 'none' },
    transitionDuration: { default: '200ms', [REDUCE]: '0s' },
    transitionTimingFunction: 'ease',
    pointerEvents: 'none',
  },
  entranceRight: {
    animationName: { default: SLIDE_IN.right, [REDUCE]: 'none' },
    animationDuration: { default: '200ms', [REDUCE]: '0s' },
    animationTimingFunction: 'ease',
  },
  entranceLeft: {
    animationName: { default: SLIDE_IN.left, [REDUCE]: 'none' },
    animationDuration: { default: '200ms', [REDUCE]: '0s' },
    animationTimingFunction: 'ease',
  },
  entranceTop: {
    animationName: { default: SLIDE_IN.top, [REDUCE]: 'none' },
    animationDuration: { default: '200ms', [REDUCE]: '0s' },
    animationTimingFunction: 'ease',
  },
  entranceBottom: {
    animationName: { default: SLIDE_IN.bottom, [REDUCE]: 'none' },
    animationDuration: { default: '200ms', [REDUCE]: '0s' },
    animationTimingFunction: 'ease',
  },
  outRight: { transform: 'translateX(100%)' },
  outLeft: { transform: 'translateX(-100%)' },
  outTop: { transform: 'translateY(-100%)' },
  outBottom: { transform: 'translateY(100%)' },
  // a grab region answers the drag, not the scroll: without this the browser
  // claims a downward pull for scrolling before the dismiss gesture sees it
  grab: { touchAction: 'none' },
  // structure only; the surface is the widget's own under the theme. The
  // panel itself does not scroll - its children own scrolling, which is what
  // keeps a footer standing while the middle moves.
  content: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    transitionProperty: { default: null, [REDUCE]: 'none' },
    overflowY: 'visible',
    // size and leading travel together, as the utility this replaces did
    fontSize: 14,
    lineHeight: '1.25rem',
  },
  overAnother: { isolation: 'isolate', backgroundColor: 'transparent' },
  overTint: { backgroundColor: `color-mix(in oklab, ${tokens.scrim} 45%, transparent)` },
  // a panel that comes in from a side takes the full height and most of the
  // width, up to a comfortable reading measure
  contentBeside: {
    height: 'calc(100% + var(--q-seen-bottom, 0px))',
    maxHeight: 'calc(100% + var(--q-seen-bottom, 0px))',
    paddingBlockEnd: 'var(--q-seen-bottom, 0px)',
    width: '75%',
    maxWidth: { default: null, [breakpoints.tablet]: '24rem', [breakpoints.desktop]: '24rem' },
  },
  // one that comes from above or below takes the width and is as tall as it
  // needs to be, and no taller than there is room for it (lib/veil.ts `seat`)
  contentAcross: {
    height: 'auto',
    width: '100%',
    minHeight: 0,
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 'auto',
  },
  // From below it comes as a card does: round where it ends, and holding what
  // is in it within that. One that takes the whole window says so itself.
  contentRisen: {
    overflowX: 'hidden',
    overflowY: 'hidden',
    borderStartStartRadius: 18,
    borderStartEndRadius: 18,
  },
  close: {
    position: 'absolute',
    insetBlockStart: 16,
    insetInlineEnd: 16,
  },
  // the head and the foot keep their size; whatever sits between them is
  // what gives when the panel runs out of room
  header: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 6,
    paddingBlock: 24,
    paddingInline: 24,
  },
  body: {
    minHeight: 0,
    flexGrow: 1,
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    // the hairline thumb with no track, as in a dialog (dialog.tsx)
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingInline: 24,
    paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
  },
  compactInset: { paddingInline: 16 },
  footer: {
    marginTop: 'auto',
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    padding: 24,
    // a panel that reaches the bottom of a phone puts its buttons where the
    // device draws its own gesture bar; the inset wins when there is one
    paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
  },
  title: {
    fontSize: 16,
    lineHeight: '1.5rem',
    fontWeight: 500,
    color: tokens.foreground,
  },
  description: {
    fontSize: 14,
    color: tokens.mutedForeground,
  },
})

const SheetCtx = React.createContext<SheetState | null>(null)

/**
 * Which way the panel came in.
 *
 * The header is a grab region only on a sheet that came up from the bottom -
 * a fact that lives on the PANEL, one level above it, which a compiled style
 * cannot read. It is passed down instead.
 */
const SideCtx = React.createContext<'top' | 'right' | 'bottom' | 'left'>('right')

function useSheet(): SheetState {
  const ctx = React.use(SheetCtx)
  if (ctx === null) throw new Error('Sheet components must sit inside <Sheet>')
  return ctx
}

function Sheet({
  open,
  defaultOpen,
  onOpenChange,
  children,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  children?: React.ReactNode
}) {
  const [inner, setInner] = React.useState(defaultOpen ?? false)
  const value = React.useMemo<SheetState>(
    () => ({
      open: open ?? inner,
      setOpen: (next) => {
        setInner(next)
        onOpenChange?.(next)
      },
    }),
    [open, inner, onOpenChange],
  )
  return <SheetCtx value={value}>{children}</SheetCtx>
}

function SheetTrigger({
  asChild = false,
  children,
  onClick,
  ...props
}: React.ComponentProps<'button'> & { asChild?: boolean }) {
  const { setOpen } = useSheet()
  if (asChild) {
    const child = React.Children.only(children) as React.ReactElement<{
      onClick?: React.MouseEventHandler
    }>
    return React.cloneElement(child, {
      onClick: (event: React.MouseEvent) => {
        child.props.onClick?.(event)
        setOpen(true)
      },
    })
  }
  return (
    <button
      type="button"
      data-slot="sheet-trigger"
      onClick={(event) => {
        onClick?.(event)
        setOpen(true)
      }}
      {...props}
    >
      {children}
    </button>
  )
}

function SheetClose({
  asChild = false,
  children,
  onClick,
  ...props
}: React.ComponentProps<'button'> & { asChild?: boolean }) {
  const { setOpen } = useSheet()
  if (asChild) {
    const child = React.Children.only(children) as React.ReactElement<{
      onClick?: React.MouseEventHandler
    }>
    return React.cloneElement(child, {
      onClick: (event: React.MouseEvent) => {
        child.props.onClick?.(event)
        setOpen(false)
      },
    })
  }
  return (
    <button
      type="button"
      data-slot="sheet-close"
      onClick={(event) => {
        onClick?.(event)
        setOpen(false)
      }}
      {...props}
    >
      {children}
    </button>
  )
}

/** how long the exit plays; the closing transition in theme.css matches it */
const EXIT_MS = 200

/**
 * Drag-down-to-dismiss for a bottom sheet, the way a phone expects.
 *
 * Only a drag that STARTS on a declared grab region counts - the grabber
 * bar, a header stamped `data-sheet-grab` (SheetHeader carries it for
 * free) - so pulling the content itself scrolls it and never closes the
 * panel. The panel follows the finger raw; releasing past the threshold
 * hands the panel, at its current offset, to the data-closing exit, and
 * releasing short of it runs the panel back.
 */
function useDragDismiss(
  active: boolean,
  closing: boolean,
  panelOf: () => HTMLElement | null,
  requestClose: () => void,
) {
  const drag = React.useRef<{ pointer: number; startY: number; dy: number } | null>(null)

  // the exit takes over from wherever the finger left the panel: clearing
  // the inline transform while the closing transition stands lets CSS
  // animate current offset -> off-screen instead of snapping to the top
  React.useEffect(() => {
    if (!closing) return
    const panel = panelOf()
    if (panel !== null) {
      panel.style.transform = ''
      panel.style.transition = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing])

  if (!active) return {}
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (closing || drag.current !== null) return
      const target = event.target as HTMLElement
      // a drag begins on a grab region and never on a control inside one
      if (target.closest('[data-sheet-grab]') === null) return
      if (target.closest('button, a, input, textarea, select') !== null) return
      drag.current = { pointer: event.pointerId, startY: event.clientY, dy: 0 }
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // a pointer id the platform has no record of; the drag still counts
      }
      const panel = panelOf()
      if (panel !== null) panel.style.transition = 'none'
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const held = drag.current
      if (held === null || held.pointer !== event.pointerId) return
      held.dy = Math.max(0, event.clientY - held.startY)
      const panel = panelOf()
      if (panel !== null) panel.style.transform = `translateY(${held.dy}px)`
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const held = drag.current
      if (held === null || held.pointer !== event.pointerId) return
      drag.current = null
      const panel = panelOf()
      const height = panel?.offsetHeight ?? 0
      if (held.dy > Math.min(96, height * 0.3) && held.dy > 48) {
        requestClose()
        return
      }
      if (panel !== null) {
        panel.style.transition = 'transform 150ms cubic-bezier(0.4, 0, 0.2, 1)'
        panel.style.transform = 'translateY(0)'
        window.setTimeout(() => {
          panel.style.transition = ''
          panel.style.transform = ''
        }, 160)
      }
    },
    onPointerCancel: () => {
      drag.current = null
      const panel = panelOf()
      if (panel !== null) {
        panel.style.transition = ''
        panel.style.transform = ''
      }
    },
  }
}

function SheetContent(
  given: React.ComponentProps<'div'> & {
    side?: 'top' | 'right' | 'bottom' | 'left'
    showCloseButton?: boolean
    /** Focus the panel on open without spotlighting its first control. */
    restfulFocus?: boolean
    /**
     * It was opened from another sheet and lies over it: the page is veiled
     * already, and what is left in sight of the one below stays sharp.
     */
    over?: boolean
    /** the formal StyleX extension seat */
    xstyle?: stylex.StyleXStyles
  },
) {
  const { open, setOpen } = useSheet()
  const {
    className,
    xstyle,
    children,
    side = 'right',
    showCloseButton = true,
    restfulFocus = false,
    over = false,
    ...props
  } = useAsItWas(given, open)
  // a STABLE ref object - the focus trap re-runs its focus routine when
  // the content ref identity changes
  const contentRef = React.useRef<HTMLDivElement>(null)
  const { shown, closing } = useExit(open, EXIT_MS, contentRef)
  // One that is open by the address the page was asked for is part of the page
  // as it first stands, and does not come onto it. Opened again, it does.
  const hydrating = useHydrating()
  const [there, setThere] = React.useState(hydrating && open)
  if (there && !open) setThere(false)
  const dragHandlers = useDragDismiss(
    side === 'bottom',
    closing,
    () => contentRef.current,
    () => setOpen(false),
  )
  // the page behind a modal leaves the conversation entirely - once the panel
  // is there, and no longer than it is open
  const standing = open && shown
  const height = useModalLayer(standing, () => setOpen(false))
  React.useEffect(() => {
    if (!standing) return
    return retainInertBackground(() => contentRef.current)
  }, [standing])
  return (
    <MDrawer.Root
      opened={shown}
      onClose={() => setOpen(false)}
      position={side}
      trapFocus
      // see lib/use-focus-back.ts
      returnFocus={false}
      lockScroll
      zIndex={height}
      // see hooks/use-modal-layer.ts
      closeOnEscape={false}
      closeOnClickOutside
      // motion has one owner and it is not the widget: entrances are CSS
      // insertion animations, exits are the data-closing transition, and
      // the widget only mounts and unmounts
      transitionProps={{ duration: 0 }}
    >
      <MDrawer.Overlay
        data-slot="sheet-overlay"
        {...(closing ? { 'data-closing': '' } : {})}
        {...stylex.props(
          over ? styles.overAnother : veil.blur,
          closing && veil.closing,
          closing && veil.exit(EXIT_MS),
        )}
      >
        <div
          aria-hidden
          {...stylex.props(
            veil.tint,
            over && styles.overTint,
            there && veil.there,
            closing && veil.closing,
            closing && veil.exit(EXIT_MS),
          )}
        />
      </MDrawer.Overlay>
      <MDrawer.Content
        data-slot="sheet-content"
        data-in-sight=""
        data-side={side}
        {...(closing ? { 'data-closing': '' } : {})}
        {...dragHandlers}
        ref={contentRef}
        // structure only; surface and the panel chrome are the widget's own.
        // classNames.content, not className: the widget duplicates className
        // onto its positioning inner element. `relative`, because the corner
        // button is anchored to this panel: while the entrance animation
        // holds a transform the panel is a containing block by accident, and
        // the moment it ends an unpositioned panel hands the button to the
        // viewport - the corner button leaping to the page corner. The panel
        // itself does not scroll (overflow back to visible) - its children
        // own scrolling, which is what keeps a footer standing while the
        // middle moves.
        classNames={{
          inner:
            stylex.props(
              seat.kept,
              (side === 'top' || side === 'bottom') && seat.across,
              side === 'top' && seat.fromAbove,
              side === 'bottom' && seat.fromBelow,
            ).className ?? '',
          content: clsx(
            stylex.props(
              styles.content,
              side === 'left' || side === 'right' ? styles.contentBeside : styles.contentAcross,
              side === 'bottom' && styles.contentRisen,
              side === 'bottom' && seat.reaches,
              !there && entranceOf(side),
              closing && styles.panelClosing,
              closing && outOf(side),
              xstyle,
            ).className,
            className,
          ),
        }}
        {...props}
      >
        {restfulFocus && <FocusTrap.InitialFocus />}
        {/* under the sheet's own title, an h2 */}
        <SideCtx value={side}>
          <HeadingRank value={2}>{children}</HeadingRank>
        </SideCtx>
        {showCloseButton && (
          <Button
            data-slot="sheet-close"
            variant="ghost"
            className={stylex.props(styles.close).className}
            size="icon-sm"
            onClick={() => setOpen(false)}
          >
            <XIcon />
            <VisuallyHidden>{action_close()}</VisuallyHidden>
          </Button>
        )}
      </MDrawer.Content>
    </MDrawer.Root>
  )
}

const entranceOf = (side: 'top' | 'right' | 'bottom' | 'left') =>
  side === 'right'
    ? styles.entranceRight
    : side === 'left'
      ? styles.entranceLeft
      : side === 'top'
        ? styles.entranceTop
        : styles.entranceBottom

const outOf = (side: 'top' | 'right' | 'bottom' | 'left') =>
  side === 'right'
    ? styles.outRight
    : side === 'left'
      ? styles.outLeft
      : side === 'top'
        ? styles.outTop
        : styles.outBottom

function SheetHeader({
  className,
  compact,
  ...props
}: React.ComponentProps<'div'> & { compact?: boolean }) {
  const fromBottom = React.use(SideCtx) === 'bottom'
  return (
    <div
      data-slot="sheet-header"
      // the header is a grab region: on a bottom sheet, dragging it down
      // dismisses the panel the way a phone expects
      data-sheet-grab=""
      {...props}
      {...seatOf(
        stylex.props(styles.header, compact && styles.compactInset, fromBottom && styles.grab),
        className,
      )}
    />
  )
}

function SheetBody({
  className,
  xstyle,
  compact,
  ...props
}: React.ComponentProps<'div'> & { xstyle?: stylex.StyleXStyles; compact?: boolean }) {
  return (
    <div
      data-slot="sheet-body"
      {...props}
      {...seatOf(stylex.props(styles.body, compact && styles.compactInset, xstyle), className)}
    />
  )
}

function SheetFooter({
  className,
  xstyle,
  ...props
}: React.ComponentProps<'div'> & {
  /** the formal StyleX extension seat */
  xstyle?: stylex.StyleXStyles
}) {
  return (
    <div
      data-slot="sheet-footer"
      {...props}
      {...seatOf(stylex.props(styles.footer, xstyle), className)}
    />
  )
}

function SheetTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return (
    <MDrawer.Title
      data-slot="sheet-title"
      {...props}
      {...seatOf(stylex.props(styles.title), className)}
    />
  )
}

function SheetDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      data-slot="sheet-description"
      {...props}
      {...seatOf(stylex.props(styles.description), className)}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
