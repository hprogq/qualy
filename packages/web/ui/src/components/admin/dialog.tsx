import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { layout } from '../../theme/layout.stylex.ts'
import { useIsBelow } from '../../hooks/use-mobile.ts'
import { useEasedArrival } from '../../hooks/use-eased-arrival.ts'
import { useOpensAnswered } from '../../hooks/use-opens-answered.ts'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../alert-dialog.tsx'
import { KeysInHand } from '../button.tsx'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../dialog.tsx'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '../sheet.tsx'

// The overlays, over the library primitives: the same prop shape as always
// (open/title/description/onClose/footer), so a screen never re-states how a
// modal opens, closes or animates.

const styles = stylex.create({
  panel: {
    width: { default: null, [breakpoints.phone]: '100%' },
    maxWidth: { default: null, [breakpoints.tablet]: '36rem', [breakpoints.desktop]: '36rem' },
  },
  // From the foot on a phone, which is where a panel comes from there: a
  // sheet sliding in from the right is a desk's gesture, and on a handset it
  // arrives from the side the thumb is not on and covers the page edge-on.
  panelBelow: {
    maxHeight: '88dvh',
    // The panel itself never scrolls: its head names the task and its foot
    // holds the way out of it, and both went up the screen with the body.
    // Nor does it scroll sideways - something inside it too wide for it is
    // that thing's own business to scroll, not the panel's.
    overflow: 'hidden',
  },
  panelFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  // a form that takes the whole handset: its own screen, not a panel over one
  panelWhole: {
    height: '100dvh',
    maxHeight: '100dvh',
    borderStartStartRadius: 0,
    borderStartEndRadius: 0,
    paddingTop: 'env(safe-area-inset-top)',
  },
  // never taller than the window; the body is the row that gives
  formShell: {
    maxHeight: `calc(${layout.seenHeight} - 2rem)`,
  },
  panelBody: { paddingBottom: 0 },
  panelStack: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 20,
    paddingBottom: 16,
  },
})

const SIZES = { default: '32rem', medium: '35rem', large: '48rem', wide: '56rem' } as const

// A centred modal for a short task - creating something, answering a
// question with a form. Content and buttons arrive as children/footer so the
// dialog itself stays text-free.
export function FormDialog({
  open: asked,
  waits = false,
  title,
  description,
  size = 'default',
  restfulFocus = false,
  whole = false,
  onClose,
  children,
  footer,
}: {
  open: boolean
  /**
   * What it is about is still being asked for: it opens with the answer, so
   * that it comes up whole, or without it once that takes longer than a moment.
   */
  waits?: boolean
  /**
   * Takes a node so a title with something beside it - a chip saying what
   * the thing being filled in is worth - is still this title rather than a
   * second heading built to look like it.
   */
  title: ReactNode
  description?: ReactNode
  /**
   * How much room the task needs. `medium` is for a grid of choices that
   * wants three across. `large` is for one with something drawn in it that
   * is read from side to side. `wide` is for a form that has something to
   * say beside it - the terms it is answering, what was already answered -
   * which at the default width would sit under the form instead of next to
   * it and stop being context.
   */
  size?: 'default' | 'medium' | 'large' | 'wide'
  /**
   * Open with the focus resting on the dialog itself rather than on its
   * first control. For a dialog whose first control is a choice made by
   * key: opened from the keyboard, the default focus paints a ring on the
   * first option, which reads as "this one is chosen" when nothing is.
   */
  restfulFocus?: boolean
  /**
   * On a phone, take the whole screen rather than rising most of the way:
   * for a long form that is the task itself, where the page behind it has
   * nothing left to say while it is being filled in.
   */
  whole?: boolean
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  const phone = useIsBelow(768)
  const open = useOpensAnswered(asked, waits)
  const body = useRef<HTMLDivElement | null>(null)
  useEasedArrival(body, waits)
  // From the foot on a phone, which is where a panel comes from there. A
  // box floating in the middle of a handset is a desk's shape: it leaves a
  // dead margin on all four sides, and the hand that has to reach its
  // buttons is at the bottom of the screen, not in the middle of it.
  if (phone) {
    return (
      <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
        {/* the same name whichever shape it takes: what addresses "the
            dialog's content" is asking about the task, not about which
            edge it came in from */}
        <SheetContent
          side="bottom"
          restfulFocus={restfulFocus}
          data-slot="dialog-content"
          data-whole={whole ? '' : undefined}
          xstyle={[styles.panelBelow, whole && styles.panelWhole]}
        >
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
            {description && <SheetDescription>{description}</SheetDescription>}
          </SheetHeader>
          {/* the same name as a dialog's body: it is the part that scrolls */}
          <SheetBody data-slot="dialog-body" xstyle={styles.panelBody}>
            <div ref={body} {...stylex.props(styles.panelStack)}>
              {children}
            </div>
          </SheetBody>
          {footer && (
            <SheetFooter xstyle={styles.panelFooter}>
              <KeysInHand>{footer}</KeysInHand>
            </SheetFooter>
          )}
        </SheetContent>
      </Sheet>
    )
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      {/* Never taller than the window, and the body is what gives: a form
          long enough to outgrow a phone used to push its own footer off the
          bottom, where the button that saves it could not be reached. */}
      <DialogContent
        restfulFocus={restfulFocus}
        size={SIZES[size]}
        className={stylex.props(styles.formShell).className}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogBody ref={body}>{children}</DialogBody>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}

// A panel docked to the right edge for editing one thing in place while the
// list behind stays visible in spirit: inspect, change, close.
export function SidePanel({
  open,
  title,
  description,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  const phone = useIsBelow(768)
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      {/* from the side where there is room, and from the foot where the thumb
          is: the same panel, reached the way each screen expects */}
      <SheetContent
        side={phone ? 'bottom' : 'right'}
        xstyle={phone ? [styles.panel, styles.panelBelow] : styles.panel}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <SheetBody data-slot="dialog-body" xstyle={styles.panelBody}>
          <div {...stylex.props(styles.panelStack)}>{children}</div>
        </SheetBody>
        {footer && (
          <SheetFooter xstyle={styles.panelFooter}>
            {phone ? <KeysInHand>{footer}</KeysInHand> : footer}
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  )
}

// A real modal instead of window.confirm: it can say how much damage the
// action does, it localizes, and a browser test can read and drive it.
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  otherLabel,
  pending,
  tone = 'default',
  descriptionData,
  onConfirm,
  onOther,
  onCancel,
}: {
  open: boolean
  title: string
  description?: string
  confirmLabel: string
  cancelLabel: string
  /**
   * A third way out, offered where calling it off is not the only smaller
   * answer: the lesser commitment the question implies - keep the work
   * without handing it on - so that reaching it costs one press and not a
   * dismissal followed by hunting for the other button.
   */
  otherLabel?: string
  pending?: boolean
  /** destructive colours the confirming button, for what cannot be undone */
  tone?: 'default' | 'destructive'
  /**
   * Facts about what is being asked, carried on the description as data
   * attributes: which case of a question the sentence speaks to, for a test
   * that must not read the sentence to find out.
   */
  descriptionData?: Readonly<Record<`data-${string}`, string>>
  onConfirm: () => void
  onOther?: () => void
  onCancel: () => void
}) {
  // The words outlive the answer.
  //
  // Whoever opens one of these keeps the subject in state - which person is
  // being removed - and clears it the moment the question is answered. The
  // dialog is still on screen for the length of its closing animation, so the
  // sentence lost its name mid-fade and asked about nobody. Holding the last
  // words it was given costs nothing and means a caller can go on clearing
  // its own state the moment it is done with it.
  const [said, setSaid] = useState({ title, description, confirmLabel, otherLabel })
  useEffect(() => {
    if (open) setSaid({ title, description, confirmLabel, otherLabel })
  }, [open, title, description, confirmLabel, otherLabel])
  const shown = open ? { title, description, confirmLabel, otherLabel } : said

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{shown.title}</AlertDialogTitle>
          {shown.description !== undefined && (
            <AlertDialogDescription {...descriptionData}>
              {shown.description}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="confirm-dismiss" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </AlertDialogCancel>
          {shown.otherLabel !== undefined && onOther !== undefined && (
            <AlertDialogAction
              data-testid="confirm-other"
              variant="outline"
              onClick={onOther}
              disabled={pending}
            >
              {shown.otherLabel}
            </AlertDialogAction>
          )}
          <AlertDialogAction
            data-testid="confirm-accept"
            data-tone={tone}
            variant={tone === 'destructive' ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={pending}
          >
            {shown.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
