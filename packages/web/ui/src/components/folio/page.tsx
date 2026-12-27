import { type ReactNode, useCallback, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ContentsHead, ContentsList } from './contents.tsx'
import { ChooseCtx, Folio } from './folio.tsx'
import { FolioRise } from './rise.tsx'

const styles = stylex.create({
  // the lines bring margins of their own
  risen: { marginBlockStart: -8, marginInlineStart: -8, marginInlineEnd: -14 },
  tools: { paddingBlock: '14px 4px', paddingInline: '20px 16px' },
})

/**
 * A whole page of the folio: what it holds by name on the left, or from below
 * on a phone, and the sheet for whatever is chosen in it. The head of the
 * sheet has the key that brings the contents on a phone by itself.
 */
export function FolioPage({
  title,
  note,
  tools,
  lines,
  opened,
  wide = false,
  onAhead,
  children,
}: {
  title: string
  /** a word beside the title of the contents: what the figures count */
  note?: ReactNode
  /** what stands over the lines: a field that looks through them */
  tools?: ReactNode
  /** the contents themselves; none for a page with nothing to choose from */
  lines?: ReactNode
  /** what is open, as a word that changes when it does */
  opened: string
  wide?: boolean | 'dated'
  /** somebody seems about to pick a line of the contents, by its id */
  onAhead?: (id: string) => void
  children: ReactNode
}) {
  const [risen, setRisen] = useState(false)
  const choose = useCallback(() => setRisen(true), [])
  if (lines === undefined) {
    return (
      <Folio label={title} opened={opened}>
        {children}
      </Folio>
    )
  }
  return (
    <ChooseCtx value={choose}>
      <Folio
        label={title}
        opened={opened}
        wide={wide}
        contents={
          <>
            <ContentsHead
              title={title}
              {...(note === undefined ? {} : { note })}
              {...(tools === undefined ? {} : { tools })}
            />
            <ContentsList label={title} onAhead={onAhead}>
              {lines}
            </ContentsList>
          </>
        }
      >
        {children}
      </Folio>
      <FolioRise
        open={risen}
        title={title}
        {...(note === undefined ? {} : { note })}
        onClose={() => setRisen(false)}
      >
        <div
          onClick={(event) => {
            // whatever is chosen is what the page shows next
            const line = (event.target as Element).closest('[data-line-key]')
            if (line !== null) setRisen(false)
          }}
          {...stylex.props(styles.risen)}
        >
          {tools !== undefined && <div {...stylex.props(styles.tools)}>{tools}</div>}
          {lines}
        </div>
      </FolioRise>
    </ChooseCtx>
  )
}
