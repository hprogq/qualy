import * as stylex from '@stylexjs/stylex'
import { ListChecksIcon } from 'lucide-react'
import { HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { Bar, Work } from './Bar.tsx'
import { charterRead } from './reads.ts'
import * as m from '#messages'

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  round: {
    margin: 0,
    paddingBlock: '16px 6px',
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  },
  one: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto 84px',
    alignItems: 'center',
    columnGap: 16,
    minHeight: 46,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: { fontSize: 13, color: tokens.mutedForeground, whiteSpace: 'nowrap' },
})

/** the questions that go by a charter, under the round each is in */
export function UsesPane({ charterId }: { readonly charterId: string }) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery(
    query.listCharterUses.queryOptions(charterRead(charterId)),
  )
  const uses = data?.uses ?? []
  const rounds = [...new Map(uses.map((use) => [use.batchId, use.batchName]))]
  return (
    <Work label={m.view_uses()} bar={<Bar title={m.view_uses()} />}>
      {isError && data === undefined ? (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : data === undefined ? (
        <HandWaits end={false} />
      ) : uses.length === 0 ? (
        <Nothing fills icon={ListChecksIcon} title={m.uses_none()} says={m.uses_noneHint()} />
      ) : (
        rounds.map(([batchId, batchName]) => (
          <section key={batchId}>
            <h3 {...stylex.props(styles.round)}>{batchName}</h3>
            <ul {...stylex.props(styles.list)}>
              {uses
                .filter((use) => use.batchId === batchId)
                .map(({ itemId, itemTitle, number, clauses }) => (
                  <li key={itemId} {...stylex.props(styles.one)}>
                    <span title={itemTitle} {...stylex.props(styles.name)}>
                      {itemTitle}
                    </span>
                    <span {...stylex.props(styles.quiet)}>
                      {m.uses_clauses({ count: clauses })}
                    </span>
                    <span {...stylex.props(styles.quiet)}>{m.version_name({ number })}</span>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </Work>
  )
}
