import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ScrollTextIcon } from 'lucide-react'
import { TrailFilterKey, TrailTabs } from './TrailHand.tsx'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioSheet, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Column, factsOf } from '@qualy/web-table/column'
import { DataTable } from '@qualy/web-table/data-table'
import { ListFoot } from '@qualy/web-table/list-foot'
import { Marked } from '@qualy/web-table/marked'
import { isNarrowed } from '@qualy/web-table/place'
import { Seek } from '@qualy/web-table/seek'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { useTablePlace } from '@qualy/web-table/use-place'
import { WaitingClaims } from '@qualy/web-table/waiting'
import type { AuditActView } from '../api.ts'
import { auditApi } from './api.ts'
import { Ended, Moment, Targets } from './cells.tsx'
import { DaysBand, DaysKey } from './DaysBand.tsx'
import { ExportKey } from './ExportKey.tsx'
import { actsRead, orderAt, ROWS } from './reads.ts'
import type { TrailState } from './use-trail.ts'
import { actorWord, actWord, endedWord } from './words.ts'
import * as m from '#messages'

const styles = stylex.create({
  body: { overflowX: 'auto' },
  strong: { fontWeight: 600 },
  quiet: { color: tokens.mutedForeground },
  under: { display: 'block' },
})

/** what was done, an act to a line */
export function ActsSheet({ trail, title }: { trail: TrailState; title: string }) {
  const { place, zone, summary, write, open } = trail
  const query = useApiQuery(auditApi)
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords('acts')
  const when = useWhen()
  const read = useQuery({
    ...query.audit.listAuditActs.queryOptions(actsRead(place, zone)),
    placeholderData: (before) => before,
  })
  const page = read.data
  const acts = page?.items ?? []
  const actions = page?.actions
  // nothing has failed as long as nothing says so: the column is not worth its room
  const some = factsOf(page?.facts ?? [], 'ok').values.some(({ key }) => key !== 'success')
  const columns = useMemo((): readonly Column[] => {
    const called = new Map((actions ?? []).map(({ code, name }) => [code, name]))
    return [
      { key: 'at', name: m.column_time(), kind: 'moment', width: 158, stays: 'start' },
      { key: 'who', name: m.column_actor(), kind: 'state', width: 132 },
      {
        key: 'act',
        name: m.column_action(),
        kind: 'state',
        width: 168,
        nameOf: (code) => called.get(code) ?? code,
      },
      { key: 'to', name: m.column_target(), kind: 'text', width: 252 },
      ...(some
        ? [
            {
              key: 'ok',
              name: m.column_outcome(),
              kind: 'state',
              width: 104,
              nameOf: endedWord,
            } as const,
          ]
        : []),
      { key: 'ip', name: m.column_ip(), kind: 'text', width: 158, stays: 'end' },
    ]
  }, [actions, some])
  const sought = place.table.search
  const narrowed = isNarrowed(place.table) || place.from !== ''
  const total = page?.total ?? 0
  const many = factsOf(page?.facts ?? [], 'many')
  const objects = Math.round((many.scale?.mean ?? 0) * many.filled)
  const cell = (act: AuditActView, { key }: Column) => {
    switch (key) {
      case 'at':
        return <Moment at={act.at} />
      case 'who':
        return <Marked text={actorWord(act.actor)} sought={sought} />
      case 'act':
        return <span {...stylex.props(styles.strong)}>{actWord(act)}</span>
      case 'to':
        return <Targets act={act} sought={sought} />
      case 'ok':
        return <Ended of={act} />
      default:
        return <span {...stylex.props(styles.quiet)}>{act.clientIp}</span>
    }
  }
  const clear = () => write({ q: '', f: '', from: '', to: '', page: '' })
  return (
    <FolioSheet>
      <FolioHead
        ruled
        page={m.events_title()}
        title={title}
        contentsLabel={m.trail_choose()}
        tools={
          <>
            <Seek label={m.acts_seek()} sought={sought} onSeek={(search) => moves.go({ search })} />
            <AtWidth from={768}>
              <DaysKey trail={trail} />
            </AtWidth>
            <AtWidth below={768}>
              <TrailFilterKey trail={trail} />
            </AtWidth>
          </>
        }
        keys={<ExportKey trail={trail} title={title} total={total} />}
        handLine={<TrailTabs trail={trail} />}
      />
      <FolioBody xstyle={styles.body} data-testid="trail-body">
        <DaysBand
          trail={trail}
          days={summary.data?.days}
          stale={summary.isPlaceholderData}
          says={page === undefined ? null : m.acts_says({ acts: total, targets: objects })}
          of={(day) =>
            day.failed > 0
              ? m.acts_onDayFailed({ count: day.many, failed: day.failed })
              : m.acts_onDay({ count: day.many })
          }
          failed={(count) => m.acts_failed({ count })}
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
            narrowed ? (
              <Nothing
                state="narrowed"
                title={m.acts_noMatch()}
                says={m.trail_noMatchHint()}
                data-testid="trail-empty"
              >
                <Button variant="outline" onClick={clear}>
                  {m.trail_clear()}
                </Button>
              </Nothing>
            ) : (
              <Nothing icon={ScrollTextIcon} title={m.acts_none()} data-testid="trail-empty" />
            )
          ) : (
            <>
              <AtWidth from={768}>
                <DataTable
                  table="audit-acts"
                  label={title}
                  columns={columns}
                  facts={page?.facts ?? []}
                  people={total}
                  order={orderAt(place.table)}
                  moves={moves}
                  words={words}
                  rows={acts}
                  rowKey={({ id }) => id}
                  cell={cell}
                  stale={read.isPlaceholderData}
                  onOpen={({ id }) => open(id)}
                  onHide={() => {}}
                />
              </AtWidth>
              <AtWidth below={768}>
                {acts.map((act) => (
                  <HandLine
                    key={act.id}
                    data-act={act.actionCode}
                    name={actWord(act)}
                    beside={act.many > 1 ? m.acts_targets({ count: act.many }) : undefined}
                    under={
                      act.targets.length === 0
                        ? actorWord(act.actor)
                        : m.acts_line({
                            targets: act.targets.join(m.words_and()),
                            actor: actorWord(act.actor),
                          })
                    }
                    end={
                      <>
                        <span {...stylex.props(styles.under)}>{when.day(Date.parse(act.at))}</span>
                        <span {...stylex.props(styles.under)}>
                          {act.outcome === 'success' ? (
                            when.time(Date.parse(act.at))
                          ) : (
                            <Ended of={act} />
                          )}
                        </span>
                      </>
                    }
                    onOpen={() => open(act.id)}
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
          label={m.acts_pages()}
          shown={m.acts_shown}
          picked={null}
          onDrop={() => {}}
        />
      )}
    </FolioSheet>
  )
}
