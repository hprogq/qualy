import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, PageLink, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useState } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import { formulaApi } from '../api.ts'
import * as m from '#messages'

// The questions a formula, or one of its versions, scores: each by its name
// and the round it is in, and the way to it.

const styles = stylex.create({
  scroll: { minHeight: 0, flexGrow: 1, overflowY: 'auto' },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: { default: 52, [breakpoints.phone]: 60 },
    alignItems: 'center',
    gap: 12,
    marginInline: { default: 24, [breakpoints.phone]: 16 },
    paddingBlock: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    color: 'inherit',
    textDecoration: 'none',
    outline: 'none',
    borderRadius: { default: null, ':focus-visible': 6 },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    textDecorationLine: { default: 'none', [stylex.when.ancestor(':hover')]: 'underline' },
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
    textUnderlineOffset: 3,
  },
  round: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  version: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  onward: { flexShrink: 0, color: tokens.mutedForeground },
  note: {
    margin: 0,
    paddingBlock: 12,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  waiting: { display: 'flex', flexDirection: 'column', gap: 20, padding: '20px 24px' },
  more: { marginBlock: 8, marginInlineStart: 14 },
})

export const useUses = (functionId: string, versionNo: number | null, page: number) => {
  const query = useApiQuery(formulaApi)
  return useQuery({
    ...query.assessmentFormula.listFormulaUses.queryOptions({
      params: { functionId },
      query: {
        page: String(page),
        ...(versionNo === null ? {} : { versionNo: String(versionNo) }),
      },
    }),
    placeholderData: (before, was) =>
      was?.meta?.['of'] === `${functionId}/${String(versionNo)}` ? before : undefined,
    meta: { of: `${functionId}/${String(versionNo)}` },
  })
}

export function UsesPanel({
  functionId,
  versionNo,
}: {
  readonly functionId: string
  /** one of its versions; null for all of them, each line then saying which */
  readonly versionNo: number | null
}) {
  const loadFailure = useLoadFailure()
  const [page, setPage] = useState(1)
  const read = useUses(functionId, versionNo, page)
  if (read.isError) {
    return (
      <LoadFailure
        size="section"
        failure={loadFailure.of(read.error)}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
      />
    )
  }
  if (read.data === undefined) {
    return (
      <div role="status" {...stylex.props(styles.waiting)}>
        {['62%', '48%'].map((width, index) => (
          <Skeleton key={index} height={12} width={width} radius={4} />
        ))}
      </div>
    )
  }
  const { items, elsewhere, total, pageSize } = read.data
  if (items.length === 0 && elsewhere === 0) {
    return <Nothing small fills title={m.uses_none()} says={m.uses_noneHint()} />
  }
  return (
    <div data-testid="formula-uses" {...stylex.props(styles.scroll)}>
      <ul {...stylex.props(styles.list)}>
        {items.map(({ item, batch, releaseName }) => {
          const words = (
            <>
              <span {...stylex.props(styles.words)}>
                <span {...stylex.props(styles.name)}>{item.title}</span>
                <span {...stylex.props(styles.round)}>{batch.name}</span>
              </span>
              {versionNo === null && <span {...stylex.props(styles.version)}>{releaseName}</span>}
            </>
          )
          return (
            <li key={item.id}>
              <PageLink
                page="assessment/batch-items"
                params={{ batchId: batch.id }}
                search={{ question: item.id }}
                unavailable={<span {...stylex.props(styles.line)}>{words}</span>}
                className={stylex.props(styles.line, stylex.defaultMarker()).className}
              >
                {words}
                <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.onward)} />
              </PageLink>
            </li>
          )
        })}
      </ul>
      {elsewhere > 0 && (
        <p {...stylex.props(styles.note)}>{m.uses_elsewhere({ count: elsewhere })}</p>
      )}
      {total > page * pageSize && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setPage(page + 1)}
          className={stylex.props(styles.more).className}
        >
          {m.uses_next()}
        </Button>
      )}
    </div>
  )
}
