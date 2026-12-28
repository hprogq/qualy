import { type ReactNode, use } from 'react'
import { ContentsHead, ContentsList } from './contents.tsx'
import { Folio } from './folio.tsx'
import { FolioBack, OpenedOver } from './head.tsx'
import type { WayBack } from './level.tsx'

/**
 * A whole page of the folio: what it holds by name on the left, and the sheet for
 * whatever is chosen in it.
 *
 * In the hand it has no contents beside it. There it is as it begins until something
 * is opened (`opened`), which is a page over that: its first line has the way back to
 * how the page began (`back`), and that of the page as it begins leads to where the
 * page itself was opened from, if it stands under another. Where what is chosen only
 * narrows the page, there is nothing to go back to, and no `back` is given.
 */
export function FolioPage({
  title,
  note,
  tools,
  lines,
  opened,
  back,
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
  /** what is open, as a word that changes when it does; none while the page is as it begins */
  opened: string
  /** the way from what is open to how the page began, in the hand */
  back?: WayBack
  wide?: boolean | 'dated'
  /** somebody seems about to pick a line of the contents, by its id */
  onAhead?: (id: string) => void
  children: ReactNode
}) {
  const out = use(FolioBack)
  const over = opened !== '' && back !== undefined
  const sheet = (
    <FolioBack value={over ? back : out}>
      <OpenedOver value={over}>{children}</OpenedOver>
    </FolioBack>
  )
  if (lines === undefined) {
    return (
      <Folio label={title} opened={opened}>
        {sheet}
      </Folio>
    )
  }
  return (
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
      {sheet}
    </Folio>
  )
}
