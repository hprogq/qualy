import { type ReactNode, useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FolioRise } from '@qualy/ui/folio'
import type { Content } from '../../api.ts'
import { FlowLines } from '../FlowLines.tsx'
import { boxOf, pagesOfClause } from '../paper-places.ts'
import { PaperPage } from '../PaperPage.tsx'
import { usePagesOf, usePictures } from '../use-paper.ts'
import type { Row } from '../text/state.ts'
import * as m from '#messages'

const styles = stylex.create({
  pages: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 },
})

/** all of the file, brought to the clause as soon as it is known where that stands */
function Paper({
  charterId,
  content,
  at,
}: {
  readonly charterId: string
  readonly content: Content
  readonly at: Row | null
}) {
  const { pages, edition } = content
  const paged = edition.paged === true
  const picture = usePictures(charterId)
  const known = usePagesOf(charterId, edition.id, paged && at !== null ? pagesOfClause(at) : [])
  const inner = useRef<HTMLDivElement>(null)
  const page = at === null ? undefined : pagesOfClause(at)[0]
  const there = page !== undefined && known.has(page)
  useEffect(() => {
    const own = inner.current
    const place =
      own?.querySelector('[data-mark]') ??
      own?.querySelector(`[data-page-no="${String(page)}"]`) ??
      own?.querySelector('[data-on]')
    place?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [page, there])
  return (
    <div ref={inner} data-testid="hand-paper">
      {paged ? (
        <div {...stylex.props(styles.pages)}>
          {pages.map((one) => {
            const box = at === null ? null : boxOf(known.get(one.number), at.lines)
            return (
              <PaperPage
                key={one.number}
                number={one.number}
                width={one.width}
                height={one.height}
                src={picture(one)}
                marks={box === null ? [] : [{ at: box }]}
              />
            )
          })}
        </div>
      ) : (
        <FlowLines charterId={charterId} content={content} chosen={at?.lines ?? null} />
      )}
    </div>
  )
}

/** the file a charter came as, from below, at the clause somebody was reading */
export function PaperRise({
  open,
  charterId,
  content,
  at,
  foot,
  onClose,
}: {
  readonly open: boolean
  readonly charterId: string
  readonly content: Content
  /** the clause that is looked for in it */
  readonly at: Row | null
  readonly foot: ReactNode
  readonly onClose: () => void
}) {
  const { pages, edition } = content
  const page = at === null ? undefined : pagesOfClause(at)[0]
  return (
    <FolioRise
      open={open}
      title={m.paper_title()}
      note={
        edition.paged === true && page !== undefined
          ? m.paper_at({ page, of: Math.max(pages.length, 1) })
          : edition.fileName
      }
      onClose={onClose}
      foot={foot}
    >
      <Paper charterId={charterId} content={content} at={at} />
    </FolioRise>
  )
}
