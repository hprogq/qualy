import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { AsyncSection, ConfirmDialog, RadioGroup } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioPart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useLingering } from '@qualy/ui/use-lingering'
import {
  cursorPages,
  PageLink,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import type { ExemptedRow, ReachView } from '../../api.ts'
import { llmApi } from '../api.ts'
import { exemptedRead } from '../reads.ts'
import { useSettingsChange } from '../settings-change.ts'
import * as m from '#messages'

// Who may use AI here, and whom no limit of their own holds. Everybody else
// has the same: there are no grades of it to be given out.

const styles = stylex.create({
  says: {
    margin: 0,
    marginBlockStart: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  quiet: { color: tokens.mutedForeground },
  rows: { margin: 0, padding: 0, listStyle: 'none' },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    paddingBlock: 11,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  who: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    alignItems: { default: 'baseline', [breakpoints.phone]: 'flex-start' },
    columnGap: 12,
  },
  name: { fontWeight: 600, overflowWrap: 'anywhere' },
  number: { color: tokens.surfaceMutedForeground, fontVariantNumeric: 'tabular-nums' },
  since: {
    marginInlineStart: { default: 'auto', [breakpoints.phone]: 0 },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  act: { flexShrink: 0 },
  more: { display: 'flex', justifyContent: 'center', paddingBlockStart: 12 },
})

const RANGES = ['roles', 'everyone'] as const
type Range = (typeof RANGES)[number]

function Waiting() {
  return (
    <div aria-hidden>
      {[72, 56].map((width, at) => (
        <div key={width} {...stylex.props(styles.row, waveAt(at))}>
          <Words w={width} />
          <Words w={88} />
        </div>
      ))}
    </div>
  )
}

function Exempted() {
  const api = useApi(llmApi)
  const run = useRunApi()
  const query = useApiQuery(llmApi)
  const cache = useQueryClient()
  const failures = useLoadFailure()
  const when = useWhen()
  const [holding, hold] = useState<ExemptedRow | null>(null)
  const held = useLingering(holding)
  const key = [...query.llmFeatures.exempted.key(exemptedRead()), 'pages']
  const read = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => run(api.llmFeatures.exempted(exemptedRead(pageParam))),
    ...cursorPages,
  })
  const limit = useApiMutation({
    mutationFn: (userId: string) =>
      api.llmFeatures.limitAllowance({ params: { userId }, payload: { limited: true } }),
    onSuccess: () => {
      hold(null)
      toast.success(m.usage_limitedDone())
    },
    onError: () => void toast.error(m.usage_resetFailed()),
    onSettled: () => cache.invalidateQueries({ queryKey: key }),
  })
  const rows = read.data?.pages.flatMap(({ items }) => items) ?? []
  return (
    <>
      <AsyncSection
        pending={read.isPending}
        error={read.isError && rows.length === 0 ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={m.ai_loading()}
        retryLabel={m.ai_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<Waiting />}
      >
        {rows.length === 0 ? (
          <span {...stylex.props(styles.quiet)}>{m.exempted_none()}</span>
        ) : (
          <ul {...stylex.props(styles.rows)}>
            {rows.map((row) => (
              <li key={row.id} data-testid="ai-exempted" {...stylex.props(styles.row)}>
                <span {...stylex.props(styles.who)}>
                  <span {...stylex.props(styles.name)}>{row.displayName}</span>
                  {row.businessNo !== null && (
                    <span {...stylex.props(styles.number)}>{row.businessNo}</span>
                  )}
                  <span {...stylex.props(styles.since)}>
                    {m.exempted_by({ name: row.by, day: when.day(Date.parse(row.since)) })}
                  </span>
                </span>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => hold(row)}
                  {...stylex.props(linkStyles.link, styles.act)}
                >
                  {m.exempted_end()}
                </button>
              </li>
            ))}
          </ul>
        )}
        {read.hasNextPage && (
          <div {...stylex.props(styles.more)}>
            <Button
              variant="ghost"
              size="sm"
              disabled={read.isFetchingNextPage}
              onClick={() => void read.fetchNextPage()}
            >
              {m.changes_more()}
            </Button>
          </div>
        )}
      </AsyncSection>
      <p {...stylex.props(styles.says)}>{m.exempted_managers()}</p>
      <ConfirmDialog
        open={holding !== null}
        title={m.exempted_endAsk({ name: held?.displayName ?? '' })}
        description={m.exempted_endSays()}
        confirmLabel={m.exempted_end()}
        cancelLabel={m.ai_cancel()}
        pending={limit.isPending}
        onCancel={() => hold(null)}
        onConfirm={() => holding !== null && limit.mutate(holding.id)}
      />
    </>
  )
}

export function PeopleSheet({
  everyone,
  reach,
}: {
  everyone: boolean
  /** who comes in by a role; missing while it is counted, null where it could not be */
  reach: ReachView | undefined | null
}) {
  const [asked, ask] = useState<Range | null>(null)
  const about = useLingering(asked)
  const { make } = useSettingsChange({
    onDone: () => ask(null),
    onUnavailable: () => ask(null),
  })
  const now: Range = everyone ? 'everyone' : 'roles'
  return (
    <FolioBody data-testid="ai-people">
      <FolioPart
        name={m.range_title()}
        tools={
          <PageLink
            page="rbac/roles"
            unavailable={null}
            className={stylex.props(linkStyles.link).className}
          >
            {m.reach_roles()}
          </PageLink>
        }
      >
        <RadioGroup
          legend={m.range_title()}
          titled
          name="ai-range"
          variant="cards"
          paired
          disabled={make.isPending}
          options={[
            {
              value: 'roles',
              label: m.range_roles(),
              hint: reach ? m.range_rolesSays({ count: reach.people }) : m.range_rolesPlain(),
            },
            { value: 'everyone', label: m.range_everyone(), hint: m.range_everyoneSays() },
          ]}
          selected={now}
          onChange={(next) => next !== now && ask(next === 'everyone' ? 'everyone' : 'roles')}
        />
      </FolioPart>
      <FolioPart ruled last name={m.exempted_title()} note={m.exempted_note()}>
        <Exempted />
      </FolioPart>
      <ConfirmDialog
        open={asked !== null}
        title={about === 'everyone' ? m.range_everyoneAsk() : m.range_rolesAsk()}
        description={about === 'everyone' ? m.range_everyoneThen() : m.range_rolesThen()}
        confirmLabel={about === 'everyone' ? m.range_everyoneDo() : m.range_rolesDo()}
        cancelLabel={m.ai_cancel()}
        pending={make.isPending}
        onCancel={() => ask(null)}
        onConfirm={() => asked !== null && make.mutate({ kind: asked })}
      />
    </FolioBody>
  )
}
