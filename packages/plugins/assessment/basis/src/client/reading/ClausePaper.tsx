import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, basisUrls } from '../api.ts'
import { PaperPage } from '../charter/PaperPage.tsx'
import { PaperLines } from './PaperLines.tsx'
import type { ReadClause } from './use-question-basis.ts'

// The file a clause stands in, all of it, with the clause marked and in
// sight: whoever wants to know what stands around it reads on.

const styles = stylex.create({
  stack: {
    display: 'grid',
    boxSizing: 'border-box',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: 14,
    marginInline: 'auto',
    // as large as the reader has the papers it lies among
    width: 'calc(var(--paper-zoom, 1) * 100%)',
  },
  wait: { minHeight: 320 },
})

/** past this width a page has to be a larger picture to be sharp */
const LARGE = 720

export function ClausePaper({
  itemId,
  clause,
}: {
  readonly itemId: string
  readonly clause: Pick<ReadClause, 'id'>
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const params = { itemId, clauseId: clause.id }
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.getClauseOriginal.queryOptions({ params }),
    staleTime: Number.POSITIVE_INFINITY,
  })
  const [stack, setStack] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    stack
      ?.querySelector('[data-mark], [data-on]')
      ?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [stack])
  /** drawn so large that the smaller picture would show it */
  const [large, setLarge] = useState(false)
  useEffect(() => {
    if (stack === null) return
    const watched = new ResizeObserver(() => setLarge(stack.clientWidth > LARGE))
    watched.observe(stack)
    return () => watched.disconnect()
  }, [stack])
  if (data === undefined) {
    return isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    ) : (
      <div aria-hidden {...stylex.props(styles.wait)} />
    )
  }
  return (
    <div ref={setStack} data-testid="clause-original" {...stylex.props(styles.stack)}>
      {data.pages.map(({ number, width, height, at }) => (
        <PaperPage
          key={number}
          number={number}
          width={width}
          height={height}
          src={basisUrls.getClausePicture({
            params: { ...params, number: String(number) },
            query: { side: large ? '2400' : '1200' },
          })}
          marks={at === null ? [] : [{ at }]}
        />
      ))}
      {data.lines.length > 0 && (
        <PaperLines
          lines={data.lines.map(({ own, ...line }, at) => ({ ...line, key: String(at), on: own }))}
        />
      )}
    </div>
  )
}
