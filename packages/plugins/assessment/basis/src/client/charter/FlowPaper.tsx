import { useEffect, useMemo, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Content } from '../api.ts'
import { PaperLines } from '../reading/PaperLines.tsx'
import { PaperSide } from './Bar.tsx'
import { SubBar, SubName } from './text/TextBar.tsx'
import { pagesRead } from './reads.ts'
import * as m from '#messages'

// A file that has no pages beside its clauses, with the paragraphs that are
// spoken of there marked.

const styles = stylex.create({
  stack: { boxSizing: 'border-box', minHeight: '100%', padding: '18px 22px 40px' },
  file: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

export function FlowPaper({
  charterId,
  content,
  chosen,
  left,
}: {
  readonly charterId: string
  readonly content: Content
  /** the lines of the clause that is looked at beside it */
  readonly chosen: readonly string[] | null
  /** those that are in none of the clauses */
  readonly left?: ReadonlySet<string>
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const { data } = useQuery({
    ...query.getCharterPages.queryOptions(pagesRead(charterId, content.edition.id)),
    staleTime: Number.POSITIVE_INFINITY,
    // an edition that begins with what is saved beside it came as the same file
    placeholderData: (before) => before,
  })
  const lines = useMemo(() => data?.pages.flatMap((page) => page.lines) ?? [], [data])
  const scroll = useRef<HTMLDivElement | null>(null)
  const first = chosen?.[0]
  useEffect(() => {
    if (first === undefined) return
    const line = scroll.current?.querySelector(`[data-line="${CSS.escape(first)}"]`)
    line?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [first])
  const own = new Set(chosen)
  /** the paragraphs that are spoken of by which of them they are */
  const counts = new Map(
    content.paragraphs.flatMap(({ id, seat }) => (seat === null ? [] : [[id, seat] as const])),
  )
  return (
    <PaperSide
      ref={scroll}
      bar={
        <SubBar>
          <SubName>{m.paper_title()}</SubName>
          <span {...stylex.props(styles.file)}>{content.edition.fileName}</span>
        </SubBar>
      }
    >
      <div {...stylex.props(styles.stack)}>
        <PaperLines
          lines={lines.map(({ id, text, level, cells }) => ({
            key: id,
            text,
            level,
            cells,
            on: own.has(id),
            off: left?.has(id) ?? false,
            number: counts.get(id),
          }))}
        />
      </div>
    </PaperSide>
  )
}
