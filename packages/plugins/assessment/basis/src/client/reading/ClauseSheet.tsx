import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { ReviewPieceContext } from '@qualy/plugin-assessment/surfaces'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { clauseName } from '../charter/clause-names.ts'
import { ClauseText } from '../kit/ClauseText.tsx'
import { ClausePaper } from './ClausePaper.tsx'
import type { ReadClause } from './use-question-basis.ts'
import * as m from '#messages'

// One clause read by itself: what it says, and the file it stands in where
// that is open to the reader.

const styles = stylex.create({
  head: {
    display: 'flex',
    minHeight: 32,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 9,
    rowGap: 6,
    paddingBlockEnd: 10,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '20px',
  },
  faces: { marginInlineStart: 'auto' },
  whole: { display: 'contents' },
  words: { fontSize: { default: '14.5px', [breakpoints.phone]: '16px' }, lineHeight: 1.75 },
  framed: {
    paddingBlock: 24,
    paddingInline: { default: 32, [breakpoints.phone]: layout.pageGutter },
    fontSize: {
      default: 'calc(var(--paper-zoom, 1) * 14.5px)',
      [breakpoints.phone]: '16px',
    },
  },
})

type Face = 'words' | 'paper'

export function ClauseSheet({
  itemId,
  clause,
  frame,
}: {
  readonly itemId: string
  readonly clause: ReadClause
  /** it lies beside a claim, and is drawn as whatever lies there */
  readonly frame?: ReviewPieceContext['frame']
}) {
  // a page of paper is too small to be read in a hand, and the words are not
  const hand = useIsBelow(768)
  const framed = frame !== undefined
  const [chosen, choose] = useState<Face | null>(null)
  const face: Face = clause.opens ? (chosen ?? (hand || !framed ? 'words' : 'paper')) : 'words'
  const faces = clause.opens && (
    <ToggleGroup
      aria-label={m.reading_face()}
      size="line"
      shape="field"
      value={face}
      onValueChange={(value) => value !== '' && choose(value as Face)}
      xstyle={styles.faces}
    >
      <ToggleGroupItem value="words">{m.reading_words()}</ToggleGroupItem>
      <ToggleGroupItem value="paper">{m.paper_title()}</ToggleGroupItem>
    </ToggleGroup>
  )
  const inner =
    face === 'paper' ? (
      <ClausePaper by={{ itemId }} clauseId={clause.id} />
    ) : (
      <div {...stylex.props(styles.words, framed && styles.framed)}>
        <ClauseText body={clause.body} />
      </div>
    )
  if (frame === undefined)
    return (
      <article data-testid="clause-sheet">
        {faces && <div {...stylex.props(styles.head)}>{faces}</div>}
        {inner}
      </article>
    )
  return (
    <article data-testid="clause-sheet" {...stylex.props(styles.whole)}>
      {frame({
        name: clause.charter,
        note: [clause.code, clauseName(clause)].filter(Boolean).join(m.reading_and()),
        tools: faces,
        children: inner,
      })}
    </article>
  )
}
