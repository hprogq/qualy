import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { LogInIcon } from 'lucide-react'
import { TrailFilterKey, TrailTabs } from './TrailHand.tsx'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import * as commonMessages from '@qualy/web-i18n/messages'
import { ObjectLink, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioSheet, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Column } from '@qualy/web-table/column'
import { DataTable } from '@qualy/web-table/data-table'
import { ListFoot } from '@qualy/web-table/list-foot'
import { Marked } from '@qualy/web-table/marked'
import { isNarrowed } from '@qualy/web-table/place'
import { Seek } from '@qualy/web-table/seek'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { useTablePlace } from '@qualy/web-table/use-place'
import { WaitingClaims } from '@qualy/web-table/waiting'
import type { SignInView } from '../api.ts'
import { auditApi } from './api.ts'
import { Ended, Moment } from './cells.tsx'
import { DaysBand, DaysKey } from './DaysBand.tsx'
import { ExportKey } from './ExportKey.tsx'
import { PERSON, useOpenPerson } from './person.ts'
import { orderAt, ROWS, signInsRead } from './reads.ts'
import type { TrailState } from './use-trail.ts'
import { endedWord } from './words.ts'
import * as m from '#messages'

const styles = stylex.create({
  body: { overflowX: 'auto' },
  person: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 9 },
  name: { flexShrink: 0, fontWeight: 600, color: 'inherit', textDecoration: 'none' },
  number: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: tokens.mutedForeground,
  },
  soft: { color: tokens.surfaceMutedForeground },
  quiet: { color: tokens.mutedForeground },
  under: { display: 'block' },
})

/** everybody who came in, or tried to */
export function SignInsSheet({ trail }: { trail: TrailState }) {
  const { place, zone, write } = trail
  const query = useApiQuery(auditApi)
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords('acts')
  const when = useWhen()
  const openPerson = useOpenPerson()
  const read = useQuery({
    ...query.audit.listSignIns.queryOptions(signInsRead(place, zone)),
    placeholderData: (before) => before,
  })
  const days = useQuery({
    ...query.audit.summarizeSignIns.queryOptions({ query: { zone } }),
    placeholderData: (before) => before,
  })
  const page = read.data
  const attempts = page?.items ?? []
  const [users, doors] = [page?.users, page?.doors]
  const doorName = useMemo(() => new Map((doors ?? []).map(({ id, name }) => [id, name])), [doors])
  const columns = useMemo((): readonly Column[] => {
    const called = new Map((users ?? []).map(({ id, name }) => [id, name]))
    return [
      { key: 'at', name: m.column_time(), kind: 'moment', width: 158, stays: 'start' },
      {
        key: 'who',
        name: m.column_user(),
        kind: 'state',
        width: 212,
        nameOf: (id) => called.get(id) ?? id,
      },
      {
        key: 'door',
        name: m.column_door(),
        kind: 'state',
        width: 140,
        nameOf: (id) => doorName.get(id) ?? id,
      },
      { key: 'ok', name: m.column_outcome(), kind: 'state', width: 168, nameOf: endedWord },
      {
        key: 'device',
        name: m.column_device(),
        kind: 'state',
        width: 168,
        nameOf: (said) => said.replace('/', m.words_and()),
      },
      { key: 'ip', name: m.column_ip(), kind: 'text', width: 158, stays: 'end' },
    ]
  }, [users, doorName])
  const sought = place.table.search
  const total = page?.total ?? 0
  const deviceOf = ({ userAgent }: SignInView) =>
    deviceWords(userAgent)?.replace(' - ', m.words_and()) ?? m.device_unknown()
  const cell = (attempt: SignInView, { key }: Column) => {
    switch (key) {
      case 'at':
        return <Moment at={attempt.at} />
      case 'who':
        return attempt.user === null ? (
          <span {...stylex.props(styles.quiet)}>{m.signIns_nobody()}</span>
        ) : (
          <span {...stylex.props(styles.person)}>
            <ObjectLink
              object={{ type: PERSON, id: attempt.user.id }}
              className={stylex.props(styles.name).className ?? ''}
              unavailable={
                <span {...stylex.props(styles.name)}>
                  <Marked text={attempt.user.name} sought={sought} />
                </span>
              }
            >
              <Marked text={attempt.user.name} sought={sought} />
            </ObjectLink>
            <span {...stylex.props(styles.number)}>
              <Marked text={attempt.user.businessNo ?? ''} sought={sought} />
            </span>
          </span>
        )
      case 'door':
        return <span {...stylex.props(styles.soft)}>{doorName.get(attempt.doorId)}</span>
      case 'ok':
        return <Ended of={attempt} />
      case 'device':
        return <span {...stylex.props(styles.soft)}>{deviceOf(attempt)}</span>
      default:
        return (
          <span {...stylex.props(styles.quiet)}>
            <Marked text={attempt.clientIp ?? ''} sought={sought} />
          </span>
        )
    }
  }
  const go = (attempt: SignInView) => {
    if (attempt.user !== null && !attempt.user.gone) openPerson(attempt.user.id)
  }
  return (
    <FolioSheet>
      <FolioHead
        ruled
        page={m.events_title()}
        title={m.signIns_title()}
        contentsLabel={m.trail_choose()}
        tools={
          <>
            <Seek
              label={m.signIns_seek()}
              sought={sought}
              onSeek={(search) => moves.go({ search })}
            />
            <AtWidth from={768}>
              <DaysKey trail={trail} />
            </AtWidth>
            <AtWidth below={768}>
              <TrailFilterKey trail={trail} />
            </AtWidth>
          </>
        }
        keys={<ExportKey trail={trail} title={m.signIns_title()} total={total} />}
        handLine={<TrailTabs trail={trail} />}
      />
      <FolioBody xstyle={styles.body} data-testid="trail-body">
        <DaysBand
          trail={trail}
          days={days.data?.days}
          stale={days.isPlaceholderData}
          says={
            page === undefined ? null : m.signIns_says({ attempts: total, people: page.people })
          }
          of={(day) =>
            day.failed > 0
              ? m.signIns_onDayFailed({ count: day.many, failed: day.failed })
              : m.signIns_onDay({ count: day.many })
          }
          failed={(count) => m.signIns_failed({ count })}
        />
        <AsyncSection
          pending={read.isPending && !read.isError}
          error={read.isError && page === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={<WaitingClaims columns={columns} boxes={false} />}
        >
          {total === 0 ? (
            isNarrowed(place.table) || place.from !== '' ? (
              <Nothing
                state="narrowed"
                title={m.signIns_noMatch()}
                says={m.trail_noMatchHint()}
                data-testid="trail-empty"
              >
                <Button
                  variant="outline"
                  onClick={() => write({ q: '', f: '', from: '', to: '', page: '' })}
                >
                  {m.trail_clear()}
                </Button>
              </Nothing>
            ) : (
              <Nothing icon={LogInIcon} title={m.signIns_none()} data-testid="trail-empty" />
            )
          ) : (
            <>
              <AtWidth from={768}>
                <DataTable
                  table="audit-sign-ins"
                  label={m.signIns_title()}
                  columns={columns}
                  facts={page?.facts ?? []}
                  people={total}
                  order={orderAt(place.table)}
                  moves={moves}
                  words={words}
                  rows={attempts}
                  rowKey={({ id }) => id}
                  cell={cell}
                  stale={read.isPlaceholderData}
                  onOpen={go}
                  onHide={() => {}}
                />
              </AtWidth>
              <AtWidth below={768}>
                {attempts.map((attempt) => (
                  <HandLine
                    key={attempt.id}
                    data-outcome={attempt.outcome}
                    name={attempt.user?.name ?? m.signIns_nobody()}
                    beside={attempt.user?.businessNo}
                    under={[doorName.get(attempt.doorId), deviceOf(attempt)]
                      .filter((word) => word !== undefined)
                      .join(m.words_and())}
                    end={
                      <>
                        <span {...stylex.props(styles.under)}>
                          {when.day(Date.parse(attempt.at))}
                        </span>
                        <span {...stylex.props(styles.under)}>
                          {attempt.outcome === 'success' ? (
                            when.time(Date.parse(attempt.at))
                          ) : (
                            <Ended of={attempt} />
                          )}
                        </span>
                      </>
                    }
                    onOpen={() => go(attempt)}
                  />
                ))}
              </AtWidth>
            </>
          )}
        </AsyncSection>
      </FolioBody>
      {page !== undefined && (
        <ListFoot
          page={page.page}
          size={ROWS}
          total={total}
          moves={moves}
          label={m.signIns_pages()}
          shown={m.signIns_shown}
          picked={null}
          onDrop={() => {}}
        />
      )}
    </FolioSheet>
  )
}
