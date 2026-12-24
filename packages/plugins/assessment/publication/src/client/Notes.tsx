import { lazy, Suspense } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// What people are told beside the results, in the small markup a round's own
// note is written in. The renderer is loaded when there is something to draw;
// until it is here the words stand as they were typed.

const NoteMarkdown = lazy(() => import('@qualy/plugin-assessment/client/note'))

const styles = stylex.create({
  text: {
    maxWidth: '46rem',
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
    color: tokens.surfaceMutedForeground,
  },
  plain: { margin: 0, whiteSpace: 'pre-wrap' },
})

export function Notes({ text }: { text: string }) {
  return (
    <div data-testid="publication-notes" {...stylex.props(styles.text)}>
      <Suspense fallback={<p {...stylex.props(styles.plain)}>{text}</p>}>
        <NoteMarkdown text={text} />
      </Suspense>
    </div>
  )
}
