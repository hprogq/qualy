import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { LoadFailure, useApiQuery, useLoadFailure, useManifest } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ClausePictures } from '../../charters/files.ts'
import { basisApi } from '../api.ts'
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
  const identity = useManifest().identity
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
      {data.pages.map(({ number, width, height, pictureId, at }) => (
        <PaperPage
          key={number}
          number={number}
          width={width}
          height={height}
          src={
            pictureId === null || identity === undefined
              ? null
              : ClausePictures.at(params).contentUrl(pictureId, identity)
          }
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
