import * as stylex from '@stylexjs/stylex'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { ScrollArea } from '@qualy/ui/scroll-area'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@qualy/ui/sheet'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { SlideKey } from '../touch.tsx'

// The panel every decision is written in.

const styles = stylex.create({
  // the drawer's own shape, merged into the sheet's
  drawerPanel: {
    maxHeight: '85dvh',
    gap: 0,
    overflow: 'hidden',
    borderStartStartRadius: 20,
    borderStartEndRadius: 20,
    padding: 0,
  },
  drawerHead: { gap: 2, paddingInline: 16, paddingTop: 6, paddingBottom: 8 },
  drawerTitle: { fontSize: 15 },
  drawerHint: { fontSize: 12, lineHeight: '1rem' },
  grabber: {
    marginInline: 'auto',
    marginTop: 10,
    height: 4,
    width: 36,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 30%, transparent)`,
  },
  sheetBody: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    gap: 16,
    overflowY: 'auto',
    paddingInline: 16,
    paddingBottom: 16,
  },
  sheetFoot: {
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: 16,
    paddingTop: 12,
    paddingBottom: 'max(1.125rem, env(safe-area-inset-bottom))',
  },
  fadedHolder: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  fade: {
    position: 'absolute',
    insetInline: 0,
    bottom: 0,
    height: 36,
    pointerEvents: 'none',
    opacity: 0,
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  fadeOn: { opacity: 1 },
  fadeSurface: {
    backgroundImage: `linear-gradient(to bottom, transparent, ${tokens.surface})`,
  },
  fadeInset: {
    backgroundImage: `linear-gradient(to bottom, transparent, ${tokens.surfaceInset})`,
  },
  halfArea: { minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
})

/**
 * The touch face of a worded decision: a sheet from the foot of the screen,
 * confirmed by a slide across.
 *
 * The same questions as the dialog - the reason, the word - but where the
 * thumb is: a centred modal on a phone floats out of reach of the hand
 * that has to answer it, and the hold replaces the ⌘↵ that needs a
 * keyboard. The suggestion grid stays a desktop affordance; three columns
 * of comparison have no honest rendering at 390px.
 */
export function DecisionSheet({
  open,
  title,
  hint,
  slideLabel,
  waiting,
  ready,
  onClose,
  onConfirm,
  children,
}: {
  open: boolean
  title: string
  hint: string
  /** the slider's instruction, naming the act it completes */
  slideLabel: string
  waiting: string
  ready: boolean
  onClose: () => void
  onConfirm: () => void
  children: React.ReactNode
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="bottom" xstyle={styles.drawerPanel}>
        <span aria-hidden data-sheet-grab="" {...stylex.props(styles.grabber)} />
        <SheetHeader className={stylex.props(styles.drawerHead).className}>
          <SheetTitle className={stylex.props(styles.drawerTitle).className}>{title}</SheetTitle>
          <SheetDescription className={stylex.props(styles.drawerHint).className}>
            {hint}
          </SheetDescription>
        </SheetHeader>
        <div {...stylex.props(styles.sheetBody)}>{children}</div>
        <div {...stylex.props(styles.sheetFoot)}>
          <SlideKey label={slideLabel} waiting={waiting} ready={ready} onConfirmed={onConfirm} />
        </div>
      </SheetContent>
    </Sheet>
  )
}

/**
 * A scroll area that says it scrolls: while more lies below, its foot fades
 * into the ground it stands on. The shared bar only shows itself under a
 * pointer, and a column cut off at a clean edge reads as a column that ended.
 */
export function FadedScroll({
  ground,
  children,
}: {
  ground: 'surface' | 'inset'
  children: ReactNode
}) {
  const holder = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const viewport = holder.current?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    )
    if (viewport === null || viewport === undefined) return
    const read = () =>
      setMore(viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 4)
    read()
    viewport.addEventListener('scroll', read, { passive: true })
    const watch = new ResizeObserver(read)
    watch.observe(viewport)
    if (viewport.firstElementChild !== null) watch.observe(viewport.firstElementChild)
    return () => {
      viewport.removeEventListener('scroll', read)
      watch.disconnect()
    }
  }, [])
  return (
    <div ref={holder} {...stylex.props(styles.fadedHolder)} data-more={more}>
      <ScrollArea xstyle={styles.halfArea}>{children}</ScrollArea>
      <span
        aria-hidden
        {...stylex.props(
          styles.fade,
          ground === 'inset' ? styles.fadeInset : styles.fadeSurface,
          more && styles.fadeOn,
        )}
      />
    </div>
  )
}
