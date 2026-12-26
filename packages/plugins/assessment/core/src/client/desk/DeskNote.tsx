import { lazy, type ReactNode, Suspense, useLayoutEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { InfoIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@qualy/ui/dialog'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@qualy/ui/sheet'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { DeskPart } from './Lately.tsx'
import * as m from '#messages'

// What the round's managers wrote about it, in a small markup
// (batch/note-markdown.ts): beside the page a few lines of it at first, and the
// whole at a press, in its place. Where nothing stands beside the page a key
// opens it, since at the foot of everything else nobody would find it.

/**
 * The note as a server drew it (BatchOverviewPage.server.tsx), with the words
 * it was drawn from: shown while the round still says those words, and drawn
 * here again once it says others.
 */
export interface DrawnNote {
  readonly text: string
  readonly drawn: ReactNode
}

/** loaded when a note is shown: most pages never render one */
const NoteMarkdown = lazy(() => import('../batch/NoteMarkdown.tsx'))

const styles = stylex.create({
  text: {
    marginBlockStart: 6,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  whole: { fontSize: { default: 14.5, [breakpoints.phone]: 15.5 }, lineHeight: '25px' },
  hand: { maxHeight: '82dvh', borderStartStartRadius: 20, borderStartEndRadius: 20 },
  // the words as typed, while the renderer is still on its way
  plain: { margin: 0, whiteSpace: 'pre-wrap' },
  // a height rather than a line clamp: a list or a second paragraph is a
  // block of its own, and a clamp counts the lines of one block only
  folded: { maxHeight: 178, overflow: 'hidden' },
  faded: { maskImage: 'linear-gradient(to bottom, black calc(100% - 28px), transparent)' },
})

export function DeskNote({ text, drawn }: { text: string; drawn?: ReactNode }) {
  const body = useRef<HTMLDivElement | null>(null)
  const [whole, setWhole] = useState(false)
  // whether the fold hides anything; measured, since how much a note takes
  // depends on the width it is given, and watched as the renderer arrives,
  // which changes what is inside without resizing the box around it
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const node = body.current
    if (node === null) return
    const measure = () => setLong(node.scrollHeight > 178 + 1)
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(node)
    const rendered = new MutationObserver(measure)
    rendered.observe(node, { childList: true, subtree: true })
    return () => {
      resized.disconnect()
      rendered.disconnect()
    }
  }, [text])
  return (
    <DeskPart
      title={m.overview_batchNote()}
      testId="batch-note"
      more={
        long
          ? {
              label: (whole ? m.claims_less : m.overview_batchNoteMore)(),
              go: () => setWhole(!whole),
            }
          : undefined
      }
    >
      <div
        ref={body}
        data-long={long}
        {...stylex.props(styles.text, !whole && styles.folded, long && !whole && styles.faded)}
      >
        {drawn ?? (
          <Suspense fallback={<p {...stylex.props(styles.plain)}>{text}</p>}>
            <NoteMarkdown text={text} />
          </Suspense>
        )}
      </div>
    </DeskPart>
  )
}

/** the way to the note where it has no place on the page */
export function NoteKey({
  text,
  drawn,
  xstyle,
}: {
  text: string
  drawn?: ReactNode
  xstyle?: stylex.StyleXStyles
}) {
  const hand = useIsBelow(768)
  const key = (
    <Button variant="outline" className={stylex.props(xstyle).className}>
      <InfoIcon aria-hidden />
      {m.overview_batchNote()}
    </Button>
  )
  const body = (
    <div data-testid="batch-note-whole" {...stylex.props(styles.text, styles.whole)}>
      {drawn ?? (
        <Suspense fallback={<p {...stylex.props(styles.plain)}>{text}</p>}>
          <NoteMarkdown text={text} />
        </Suspense>
      )}
    </div>
  )
  return hand ? (
    <Sheet>
      <SheetTrigger asChild>{key}</SheetTrigger>
      <SheetContent side="bottom" xstyle={styles.hand}>
        <SheetHeader>
          <SheetTitle>{m.overview_batchNote()}</SheetTitle>
        </SheetHeader>
        <SheetBody>{body}</SheetBody>
      </SheetContent>
    </Sheet>
  ) : (
    <Dialog>
      <DialogTrigger asChild>{key}</DialogTrigger>
      <DialogContent size="34rem">
        <DialogHeader>
          <DialogTitle>{m.overview_batchNote()}</DialogTitle>
        </DialogHeader>
        <DialogBody>{body}</DialogBody>
      </DialogContent>
    </Dialog>
  )
}
