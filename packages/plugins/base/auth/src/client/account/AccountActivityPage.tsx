'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HistoryIcon, KeyRoundIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  FolioBody,
  FolioHead,
  FolioLine,
  FolioNote,
  FolioPage,
  FolioSheet,
  FolioTabs,
  HandLine,
} from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Words } from '@qualy/ui/outline'
import { Nothing } from '@qualy/ui/nothing'
import { AtWidth } from '@qualy/ui/at-width'
import { Tabs } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  PageLink,
  ScreenFill,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useReaderZone, useWhen } from '@qualy/web-runtime/when'
import { DayBars, DayBarsWait, type DayRange } from '@qualy/web-table/day-bars'
import { ListFoot } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { authApi } from '../api.ts'
import { ATTEMPTS } from '../records/attempts.ts'
import { AttemptsOutline, AttemptsTable } from '../records/AttemptsTable.tsx'
import { changesRead, signInDaysRead, signInsRead } from './reads.ts'
import * as m from '#messages'

// What has happened to the reader's account: every time somebody came in as
// them, or tried to, over the days it happened on; and what was changed about
// the account, by them or by whoever administers it.

const styles = stylex.create({
  band: {
    paddingBlock: '16px 14px',
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  over: {
    display: 'flex',
    minHeight: 28,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 4,
    marginBlockEnd: 14,
    fontSize: 14,
    lineHeight: '22px',
  },
  strong: { fontWeight: 600 },
  soft: { color: tokens.surfaceMutedForeground },
  bad: { color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground },
  spring: { flexGrow: 1 },
  end: { paddingBlockEnd: 18 },
})

type Outcome = 'all' | 'success' | 'failure'

function SignIns() {
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const zone = useReaderZone()
  const { day } = useWhen()
  const [outcome, setOutcome] = useState<Outcome>('all')
  const [range, setRange] = useState<DayRange | null>(null)
  const [page, setPage] = useState(1)
  const counted = useQuery(query.self.getSelfSignInDays.queryOptions(signInDaysRead(zone)))
  const starts = counted.data?.starts ?? []
  const days = (counted.data?.days ?? []).map(({ succeeded, failed }) => ({
    many: succeeded + failed,
    failed,
  }))
  const instant = (at: number) => new Date(at).toISOString()
  const after = range === null ? undefined : starts[range[1] + 1]
  const read = useQuery({
    ...query.self.listSelfSignIns.queryOptions(
      signInsRead(page, ATTEMPTS, {
        ...(outcome === 'all' ? {} : { outcome }),
        ...(range === null ? {} : { from: instant(starts[range[0]]!) }),
        ...(after === undefined ? {} : { to: instant(after) }),
      }),
    ),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const failed = days.reduce((sum, one) => sum + one.failed, 0)
  const succeeded = days.reduce((sum, one) => sum + one.many, 0) - failed
  const narrow = (next: () => void) => {
    next()
    setPage(1)
  }
  return (
    <>
      <FolioBody data-testid="account-sign-ins">
        {!counted.isError && (
          <div {...stylex.props(styles.band)}>
            <div {...stylex.props(styles.over)}>
              <span {...stylex.props(styles.strong)}>
                {range === null
                  ? m.activity_days({ count: 30 })
                  : range[0] === range[1]
                    ? day(starts[range[0]]!)
                    : m.activity_between({
                        from: day(starts[range[0]]!),
                        to: day(starts[range[1]]!),
                      })}
              </span>
              {counted.data === undefined && <Words w={72} />}
              {counted.data !== undefined && range === null && (
                <>
                  <span {...stylex.props(styles.soft)}>
                    {m.activity_succeeded({ count: succeeded })}
                  </span>
                  {failed > 0 && (
                    <span {...stylex.props(styles.bad)}>
                      {m.activity_failed({ count: failed })}
                    </span>
                  )}
                </>
              )}
              {range !== null && (
                <Button variant="ghost" size="xs" onClick={() => narrow(() => setRange(null))}>
                  {m.activity_allDays()}
                </Button>
              )}
              <span {...stylex.props(styles.spring)} />
              <ToggleGroup
                value={outcome}
                aria-label={m.signIns_filter()}
                onValueChange={(next) => next !== '' && narrow(() => setOutcome(next as Outcome))}
              >
                <ToggleGroupItem value="all">{m.signIns_filterAll()}</ToggleGroupItem>
                <ToggleGroupItem value="success">{m.signIns_filterSucceeded()}</ToggleGroupItem>
                <ToggleGroupItem value="failure">{m.signIns_filterRefused()}</ToggleGroupItem>
              </ToggleGroup>
            </div>
            {counted.data === undefined ? (
              <DayBarsWait height={46} />
            ) : (
              <DayBars
                height={46}
                days={days}
                starts={starts}
                says={(one) =>
                  one.failed > 0
                    ? m.doors_onDayFailed({ count: one.many, failed: one.failed })
                    : m.doors_onDay({ count: one.many })
                }
                range={range}
                onRange={(next) => narrow(() => setRange(next))}
              />
            )}
          </div>
        )}
        <AsyncSection
          pending={read.isPending}
          error={read.isError && read.data === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={<AttemptsOutline />}
        >
          {total === 0 ? (
            <Nothing
              {...(outcome === 'all' && range === null
                ? { icon: KeyRoundIcon }
                : { state: 'narrowed' })}
              title={outcome === 'all' && range === null ? m.signIns_empty() : m.activity_noMatch()}
            />
          ) : (
            <AttemptsTable rows={rows} stale={read.isPlaceholderData} />
          )}
        </AsyncSection>
        <div {...stylex.props(styles.end)}>
          <FolioNote
            act={
              <PageLink
                page="auth/account-security"
                unavailable={null}
                className={stylex.props(linkStyles.link).className}
              >
                {m.activity_devices()}
              </PageLink>
            }
          >
            {m.activity_notYou()}
          </FolioNote>
        </div>
      </FolioBody>
      <ListFoot
        page={read.data?.page ?? page}
        size={ATTEMPTS}
        total={total}
        moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
        label={m.activity_signIns()}
        shown={m.signIns_shown}
        picked={null}
        onDrop={() => {}}
      />
    </>
  )
}

function Changes() {
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const [page, setPage] = useState(1)
  const read = useQuery({
    ...query.self.listSelfAccountChanges.queryOptions(changesRead(page, ATTEMPTS)),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const by = (actor: 'self' | 'other') =>
    actor === 'self' ? m.activity_bySelf() : m.activity_byOther()
  const columns = [
    { key: 'at', name: m.signIns_time(), width: 158 },
    { key: 'what', name: m.activity_what() },
    { key: 'by', name: m.activity_by(), width: 148 },
  ]
  return (
    <>
      <FolioBody data-testid="account-changes">
        <AsyncSection
          pending={read.isPending}
          error={read.isError && read.data === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={<WaitingPlain columns={columns} width={560} />}
        >
          {total === 0 ? (
            <Nothing icon={HistoryIcon} title={m.activity_changesEmpty()} />
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={m.activity_changes()}
                  width={560}
                  rows={rows}
                  rowKey={({ id }) => id}
                  stale={read.isPlaceholderData}
                  columns={columns}
                  cell={(change, column) =>
                    column === 'at' ? (
                      when.lately(Date.parse(change.occurredAt))
                    ) : column === 'what' ? (
                      <span {...stylex.props(styles.strong)}>{change.name}</span>
                    ) : (
                      <span {...stylex.props(styles.quiet)}>{by(change.actor)}</span>
                    )
                  }
                />
              </AtWidth>
              <AtWidth below={768}>
                {rows.map((change) => (
                  <HandLine
                    key={change.id}
                    name={change.name}
                    under={by(change.actor)}
                    end={when.lately(Date.parse(change.occurredAt))}
                  />
                ))}
              </AtWidth>
            </>
          )}
        </AsyncSection>
      </FolioBody>
      <ListFoot
        page={read.data?.page ?? page}
        size={ATTEMPTS}
        total={total}
        moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
        label={m.activity_changes()}
        shown={m.signIns_shown}
        picked={null}
        onDrop={() => {}}
      />
    </>
  )
}

export default function AccountActivityPage() {
  usePageTitle(m.activity_title())
  const [tab, setTab] = usePageQueryState('tab')
  const chosen = tab === 'changes' ? 'changes' : 'sign-ins'
  return (
    <>
      <ScreenFill from="tablet" />
      <FolioPage title={m.activity_title()} opened={chosen}>
        <FolioSheet>
          <FolioHead page={m.activity_title()} title={m.activity_title()} />
          <Tabs
            variant="line"
            value={chosen}
            onValueChange={(next) => setTab(next === 'changes' ? next : '')}
          >
            <FolioLine>
              <FolioTabs
                label={m.activity_title()}
                chosen={chosen}
                tabs={[
                  { value: 'sign-ins', name: m.activity_tabSignIns() },
                  { value: 'changes', name: m.activity_changes() },
                ]}
              />
            </FolioLine>
          </Tabs>
          {chosen === 'changes' ? <Changes /> : <SignIns />}
        </FolioSheet>
      </FolioPage>
    </>
  )
}
