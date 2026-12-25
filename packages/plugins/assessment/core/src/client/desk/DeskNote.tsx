import { lazy, type ReactNode, Suspense, useLayoutEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { DeskPart } from './Lately.tsx'
import * as m from '#messages'

// What the round's managers wrote about it, in a small markup
// (batch/note-markdown.ts): a few lines of it at first, and the whole at a
// press, in its place, since it is the last thing on the page.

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
    maxWidth: 620,
    marginBlockStart: 6,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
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
