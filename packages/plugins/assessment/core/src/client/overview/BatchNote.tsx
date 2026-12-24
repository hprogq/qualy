import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { lazy, type ReactNode, Suspense, useId, useLayoutEffect, useRef, useState } from 'react'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@qualy/ui/dialog'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { overviewStyles } from './styles.ts'

// What the round's managers wrote about it.

const styles = stylex.create({
  // what the batch's managers wrote about it, over everything else
  note: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 8 },
  noteText: {
    margin: 0,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
    color: tokens.surfaceMutedForeground,
  },
  // the words as typed, while the renderer is still on its way
  notePlain: { margin: 0, whiteSpace: 'pre-wrap' },
  // about four lines, the last fading out; the whole note is a press away.
  // A height rather than a line clamp: a list or a second paragraph is a
  // block of its own, and a clamp counts the lines of one block only
  noteFolded: {
    maxHeight: '6.8em',
    overflow: 'hidden',
  },
  noteFaded: {
    maskImage: 'linear-gradient(to bottom, black calc(100% - 1.7em), transparent)',
  },
  noteDialogText: { fontSize: 14, lineHeight: 1.75, color: tokens.foreground },
  noteKeyIcon: { width: 13, height: 13 },
})

/**
 * The batch's note as a server drew it (BatchOverviewPage.server.tsx), with
 * the words it was drawn from: shown while the batch the page holds still
 * says those words, and drawn here again once it says others.
 */
export interface DrawnNote {
  readonly text: string
  readonly drawn: ReactNode
}

/** loaded when a note is shown: most pages never render one */
const NoteMarkdown = lazy(() => import('../batch/NoteMarkdown.tsx'))

/** the note's words, in its markup once the renderer is here and as typed until then */
function NoteText({ text }: { text: string }) {
  return (
    <Suspense fallback={<p {...stylex.props(styles.notePlain)}>{text}</p>}>
      <NoteMarkdown text={text} />
    </Suspense>
  )
}

/**
 * What the batch's managers wrote about it: the background to the desk, so
 * it stands under what needs doing. A notice written in a small markup
 * (batch/note-markdown.ts) - lists of what to bring, the school's own
 * document to read. About four lines at first, and the whole of it in a
 * dialog of its own rather than pushing the rest of the page down.
 */
export function BatchNote({ text, drawn }: { text: string; drawn?: ReactNode }) {
  const id = useId()
  const body = useRef<HTMLDivElement | null>(null)
  const [reading, setReading] = useState(false)
  // whether the fold hides anything; measured, since how much a note takes
  // depends on the width it is given, and watched as the renderer arrives,
  // which changes what is inside without resizing the box around it
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const node = body.current
    if (node === null) return
    const measure = () => setLong(node.scrollHeight > node.clientHeight + 1)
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
    <section
      data-testid="batch-note"
      data-long={long}
      aria-labelledby={`${id}-title`}
      {...stylex.props(styles.note)}
    >
      <h2 id={`${id}-title`} {...stylex.props(overviewStyles.sectionTitle)}>
        {m.overview_batchNote()}
      </h2>
      <div
        ref={body}
        {...stylex.props(styles.noteText, styles.noteFolded, long && styles.noteFaded)}
      >
        {drawn ?? <NoteText text={text} />}
      </div>
      {long && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setReading(true)}
          {...stylex.props(overviewStyles.noteKey)}
        >
          {m.overview_batchNoteMore()}
          <ChevronRightIcon aria-hidden {...stylex.props(styles.noteKeyIcon)} />
        </button>
      )}
      <Dialog open={reading} onOpenChange={setReading}>
        <DialogContent data-testid="batch-note-dialog" size="40rem">
          <DialogHeader>
            <DialogTitle>{m.overview_batchNote()}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div {...stylex.props(styles.noteText, styles.noteDialogText)}>
              {drawn ?? <NoteText text={text} />}
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </section>
  )
}
