import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ListChecksIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioFoot, FootSpace, HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { PlainTable } from '@qualy/web-table/plain-table'
import { Seek } from '@qualy/web-table/seek'
import { Bar, Work } from '../charter/Bar.tsx'
import { labelled } from './edition-name.ts'
import * as m from '#messages'

// The questions that go by something of the library, for whoever keeps it:
// which edition each goes by, and since when. They are told of it and no
// more: what a question goes by is for whoever runs its round to say.

const styles = stylex.create({
  seek: { width: 200 },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  name: { fontWeight: 600 },
  edition: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: 4, backgroundColor: marks.past },
  inForce: { backgroundColor: marks.settled },
  when: { color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  none: { margin: 0, padding: '28px 24px', color: tokens.surfaceMutedForeground },
  // ---- in the hand ----
  list: { margin: 0, padding: 0, listStyle: 'none' },
  one: {
    display: 'grid',
    gap: 2,
    paddingBlock: 12,
    paddingInline: 16,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '22px',
  },
  under: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
})

export interface Use {
  readonly batchId: string
  readonly batchName: string
  readonly itemId: string
  readonly itemTitle: string
  /** the edition it goes by, what that is called, and whether it is the one in force */
  readonly number: number
  readonly label: string | null
  readonly current: boolean
  readonly boundAt: string
}

function Goes({ use }: { readonly use: Use }) {
  const name = labelled(use)
  return (
    <span {...stylex.props(styles.edition)}>
      <span aria-hidden {...stylex.props(styles.dot, use.current && styles.inForce)} />
      <span title={name} {...stylex.props(styles.cut)}>
        {name}
      </span>
    </span>
  )
}

export function UsesPane<One extends Use>({
  read: { data, isError, error, refetch, isFetching },
  hint,
  clauses,
  bare = false,
}: {
  readonly read: {
    readonly data: { readonly uses: readonly One[]; readonly hidden: number } | undefined
    readonly isError: boolean
    readonly error: unknown
    readonly refetch: () => unknown
    readonly isFetching: boolean
  }
  /** what somebody does for a question to go by it */
  readonly hint: string
  /** which parts of it a question goes by, where it has parts */
  readonly clauses?: ((use: One) => string) | undefined
  /** something over it says already what it is */
  readonly bare?: boolean
}) {
  const failure = useLoadFailure()
  const when = useWhen()
  const [sought, setSought] = useState('')
  const seek = <Seek whole label={m.uses_search()} sought={sought} onSeek={setSought} />
  const frame = (body: ReactNode, foot?: ReactNode, searches = false) => (
    <Work
      label={m.view_uses()}
      bar={
        !bare && (
          <Bar title={m.view_uses()}>
            {searches && <span {...stylex.props(styles.seek)}>{seek}</span>}
          </Bar>
        )
      }
      foot={foot}
    >
      {body}
    </Work>
  )
  if (isError && data === undefined) {
    return frame(
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />,
    )
  }
  if (data === undefined) return frame(<HandWaits end={false} />)
  const { uses, hidden } = data
  if (uses.length === 0) {
    return frame(
      <Nothing
        fills
        icon={ListChecksIcon}
        title={hidden === 0 ? m.uses_none() : m.uses_onlyHidden({ count: hidden })}
        says={hidden === 0 ? hint : m.uses_hiddenHint()}
      />,
    )
  }
  const words = sought.trim().toLowerCase()
  const shown = uses.filter(({ itemTitle, batchName }) =>
    `${itemTitle} ${batchName}`.toLowerCase().includes(words),
  )
  const cells: Record<string, (use: One) => ReactNode> = {
    item: ({ itemTitle }) => (
      <span title={itemTitle} {...stylex.props(styles.cut, styles.name)}>
        {itemTitle}
      </span>
    ),
    round: ({ batchName }) => (
      <span title={batchName} {...stylex.props(styles.cut)}>
        {batchName}
      </span>
    ),
    clauses: (use) => (
      <span title={clauses?.(use)} {...stylex.props(styles.cut)}>
        {clauses?.(use)}
      </span>
    ),
    edition: (use) => <Goes use={use} />,
    since: ({ boundAt }) => (
      <span {...stylex.props(styles.when)}>{when.day(Date.parse(boundAt))}</span>
    ),
  }
  return frame(
    shown.length === 0 ? (
      <p {...stylex.props(styles.none)}>{m.uses_noMatch()}</p>
    ) : (
      <>
        <AtWidth from={768}>
          <PlainTable
            label={m.view_uses()}
            width={760}
            rows={shown}
            rowKey={({ itemId, number }) => `${itemId} ${String(number)}`}
            columns={[
              { key: 'item', name: m.uses_item(), width: 210 },
              { key: 'round', name: m.uses_round() },
              ...(clauses === undefined
                ? []
                : [{ key: 'clauses', name: m.uses_clauses(), width: 220 }]),
              { key: 'edition', name: m.uses_edition(), width: 220 },
              { key: 'since', name: m.uses_since(), width: 150, figure: true },
            ]}
            cell={(use, column) => cells[column]!(use)}
          />
        </AtWidth>
        <AtWidth below={768}>
          <ul {...stylex.props(styles.list)}>
            {shown.map((use) => (
              <li key={`${use.itemId} ${String(use.number)}`} {...stylex.props(styles.one)}>
                <span {...stylex.props(styles.name)}>{use.itemTitle}</span>
                <span {...stylex.props(styles.under)}>{use.batchName}</span>
                {clauses !== undefined && (
                  <span {...stylex.props(styles.under)}>{clauses(use)}</span>
                )}
                <span {...stylex.props(styles.under)}>
                  <Goes use={use} />
                </span>
              </li>
            ))}
          </ul>
        </AtWidth>
      </>
    ),
    hidden > 0 && (
      <FolioFoot label={m.view_uses()}>
        <FootSpace>{m.uses_hidden({ count: hidden })}</FootSpace>
      </FolioFoot>
    ),
    true,
  )
}
