import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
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
  // which clause it is stays in sight, whatever of the file goes by under it
  stays: {
    position: 'sticky',
    // over the room the pane leaves above what lies in it
    insetBlockStart: -14,
    zIndex: 1,
    marginBlockStart: -14,
    marginInline: { default: -18, [breakpoints.phone]: `calc(-1 * ${layout.pageGutter})` },
    paddingBlock: 9,
    paddingInline: { default: 20, [breakpoints.phone]: layout.pageGutter },
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  name: { margin: 0, fontSize: 'inherit', fontWeight: 600 },
  from: { color: tokens.mutedForeground },
  faces: { marginInlineStart: 'auto' },
  sheet: {
    boxSizing: 'border-box',
    paddingBlock: 18,
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.divider}`,
    fontSize: {
      default: 'calc(var(--paper-zoom, 1) * 14.5px)',
      [breakpoints.phone]: '16px',
    },
    lineHeight: 1.75,
  },
  quiet: {
    paddingBlock: 0,
    paddingInline: 0,
    backgroundColor: 'transparent',
    boxShadow: 'none',
  },
})

type Face = 'words' | 'paper'

export function ClauseSheet({
  itemId,
  clause,
  titled = true,
}: {
  readonly itemId: string
  readonly clause: ReadClause
  /** it says what it is called; false where that stands over it already */
  readonly titled?: boolean
}) {
  // a page of paper is too small to be read in a hand, and the words are not
  const hand = useIsBelow(768)
  const [chosen, choose] = useState<Face | null>(null)
  const face: Face = clause.opens ? (chosen ?? (hand || !titled ? 'words' : 'paper')) : 'words'
  return (
    <article data-testid="clause-sheet">
      {(titled || clause.opens) && (
        <div {...stylex.props(styles.head, titled && styles.stays)}>
          {titled && (
            <>
              <h3 {...stylex.props(styles.name)}>{clauseName(clause)}</h3>
              {clause.topic !== '' && <span>{clause.topic}</span>}
              {clause.code !== null && <span {...stylex.props(styles.from)}>{clause.code}</span>}
            </>
          )}
          {clause.opens && (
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
          )}
        </div>
      )}
      {face === 'paper' ? (
        <ClausePaper itemId={itemId} clause={clause} />
      ) : (
        <div {...stylex.props(styles.sheet, !titled && styles.quiet)}>
          <ClauseText body={clause.body} />
        </div>
      )}
    </article>
  )
}
