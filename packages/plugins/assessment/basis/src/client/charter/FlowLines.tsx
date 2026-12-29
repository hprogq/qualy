import { useMemo } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Content } from '../api.ts'
import { PaperLines } from '../reading/PaperLines.tsx'
import { pagesRead } from './reads.ts'

/** a file that is a flow of words and has no pages, as it was read */
export function FlowLines({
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
  const own = new Set(chosen)
  /** the paragraphs that are spoken of by which of them they are */
  const counts = new Map(
    content.paragraphs.flatMap(({ id, seat }) => (seat === null ? [] : [[id, seat] as const])),
  )
  return (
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
  )
}
