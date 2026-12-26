import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import NoteMarkdown from '@qualy/plugin-assessment/client/note'

// What people are told beside the results, in the small markup a round's own
// note is written in. The renderer comes with the page: fetched after it, the
// words stood there as they were typed first, and everything under them moved
// when they were drawn.

const styles = stylex.create({
  text: {
    maxWidth: '46rem',
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
    color: tokens.surfaceMutedForeground,
  },
})

export function Notes({ text }: { text: string }) {
  return (
    <div data-testid="publication-notes" {...stylex.props(styles.text)}>
      <NoteMarkdown text={text} />
    </div>
  )
}
