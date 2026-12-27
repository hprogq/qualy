import * as stylex from '@stylexjs/stylex'
import { ShieldPlusIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { useWhen } from '@qualy/web-runtime/when'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { briefSpan } from '../claims/words.ts'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { type PlainColumn, PlainTable } from '@qualy/web-table/plain-table'
import { again } from './begun.ts'
import type { StaffDeed } from './deeds.ts'
import { STAFF_ROWS, temporaryFilterAt } from './reads.ts'
import { rows as styles } from './row-styles.ts'
import { placeAt, type StageSpan } from './stage-scale.ts'
import { StaffName } from './StaffName.tsx'
import { isPlain, type StaffGo } from './use-staff-go.ts'
import { useStaffPicks } from './use-staff-picks.ts'
import type { TemporaryDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { useStageSpans } from './use-stage-spans.ts'
import { unitWord } from './words.ts'
import { WaitingPlain } from '@qualy/web-table/waiting'
import * as m from '#messages'

// Whom this round brought in for itself, along its own stages: from when and
// until when each may act here, what is left of it, and which steps nobody
// would be left for once it runs out.

/** past as many stages as this there is no room for their names */
const NAMED = 9

const local = stylex.create({
  stages: { position: 'relative', display: 'block', height: 24 },
  stage: {
    boxSizing: 'border-box',
    position: 'absolute',
    insetBlock: 0,
    borderInlineEndWidth: 2,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.surfaceInset,
  },
  span: (left: number, wide: number) => ({
    insetInlineStart: `${String(left * 100)}%`,
    width: `${String(wide * 100)}%`,
  }),
  stageName: {
    display: 'block',
    height: 24,
    paddingInline: 3,
    borderRadius: 5,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    textAlign: 'center',
    fontSize: 12,
    lineHeight: '24px',
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  stageNow: {
    fontWeight: 600,
    color: tokens.foreground,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 20%, ${tokens.surface})`,
  },
  bar: {
    position: 'relative',
    display: 'block',
    height: 10,
    marginBlockStart: 3,
    borderRadius: 5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, transparent)`,
  },
  run: { position: 'absolute', insetBlock: 0, minWidth: 6, borderRadius: 5 },
  near: { backgroundColor: `color-mix(in oklab, ${marks.due} 65%, transparent)` },
  standing: { backgroundColor: `color-mix(in oklab, ${marks.settled} 50%, transparent)` },
  over: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 18%, transparent)` },
  now: (left: number) => ({
    position: 'absolute',
    insetInlineStart: `${String(left * 100)}%`,
    insetBlock: -4,
    width: 2,
    marginInlineStart: -1,
    borderRadius: 1,
    backgroundColor: tokens.foreground,
  }),
  told: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 10,
    marginBlockStart: 5,
    fontSize: 13,
    lineHeight: '18px',
  },
  until: { fontWeight: 500, whiteSpace: 'nowrap' },
  note: { marginInlineStart: 10 },
})

/** the stages over the bars, each as wide as any other */
export function StageHeads({ spans }: { spans: readonly StageSpan[] }) {
  if (spans.length === 0) return <>{m.access_columnUntil()}</>
  return (
    <>
      <VisuallyHidden>{m.access_columnUntil()}</VisuallyHidden>
      <span aria-hidden {...stylex.props(local.stages)}>
        {spans.map(({ id, name, status }, at) => (
          <span
            key={id}
            title={name}
            {...stylex.props(local.stage, local.span(at / spans.length, 1 / spans.length))}
          >
            <span {...stylex.props(local.stageName, status === 'current' && local.stageNow)}>
              {spans.length > NAMED ? '' : name}
            </span>
          </span>
        ))}
      </span>
    </>
  )
}

export function StageBar({
  row,
  spans,
  now,
}: {
  row: TemporaryDto
  spans: readonly StageSpan[]
  now: number
}) {
  const { holding, state } = row
  if (spans.length === 0) return null
  const from = placeAt(spans, Date.parse(holding.granted.at))
  const to = placeAt(spans, holding.until === null ? null : Date.parse(holding.until))
  return (
    <span aria-hidden data-testid="stage-bar" {...stylex.props(local.bar)}>
      <span {...stylex.props(local.run, local.span(from, Math.max(0, to - from)), local[state])} />
      <span {...stylex.props(local.now(placeAt(spans, now)))} />
    </span>
  )
}

/** until when, what is left of it, what it leaves behind, and who gave it with what words */
export function TemporarySays({ row, now }: { row: TemporaryDto; now: number }) {
  const when = useWhen()
  const listed = useList()
  const { holding, state, empties } = row
  const until = holding.until === null ? null : Date.parse(holding.until)
  const { at, by } = holding.granted
  return (
    <>
      <span {...stylex.props(local.told)}>
        <span
          {...stylex.props(
            local.until,
            state === 'near' && styles.lack,
            state === 'over' && styles.quiet,
          )}
        >
          {until === null
            ? m.access_untilEnd()
            : state === 'over'
              ? m.access_endedAt({ at: when.moment(until) })
              : m.access_endsAt({ at: when.until(until) })}
        </span>
        {until !== null && state !== 'over' && (
          <span {...stylex.props(styles.quiet)}>
            {m.access_left({ span: briefSpan(until - now) })}
          </span>
        )}
        {empties.length > 0 && (
          <span {...stylex.props(styles.lack)}>
            {m.access_endsEmpty({ units: listed(empties.map(unitWord)) })}
          </span>
        )}
      </span>
      <span {...stylex.props(styles.under, styles.cut)}>
        {m.access_givenBy({ by: by ?? '', at: when.moment(Date.parse(at)) })}
        {holding.note !== null && (
          <span title={holding.note} {...stylex.props(local.note)}>
            {holding.note}
          </span>
        )}
      </span>
    </>
  )
}

export function TemporaryKeys({
  row,
  over,
  onDeed,
  touch = false,
}: {
  row: TemporaryDto
  over: boolean
  onDeed: (deed: StaffDeed) => void
  touch?: boolean
}) {
  const { holding, state, mine } = row
  if (!mine || holding.sourceId === null) return null
  const key = touch ? { className: stylex.props(styles.key).className } : ({ size: 'sm' } as const)
  const appointments = { sourceIds: [holding.sourceId] }
  if (state === 'over')
    return over ? null : (
      <span {...stylex.props(touch ? styles.keys : styles.acts)}>
        <Button variant="outline" {...key} onClick={() => onDeed(again(row))}>
          {m.access_again()}
        </Button>
      </span>
    )
  return (
    <span {...stylex.props(touch ? styles.keys : styles.acts)}>
      {!over && (
        <Button variant="outline" {...key} onClick={() => onDeed({ kind: 'until', appointments })}>
          {m.access_adjustKey()}
        </Button>
      )}
      <Button variant="outline" {...key} onClick={() => onDeed({ kind: 'revoke', appointments })}>
        {m.access_dismissKey()}
      </Button>
    </span>
  )
}

export function NoTemporary({ work, go }: { work: Staff; go: StaffGo }) {
  const plain = isPlain(work.place)
  return (
    <NothingHere
      state={plain ? 'none' : 'narrowed'}
      title={plain ? m.access_noTemporary() : m.access_noTemporaryMatch()}
      says={plain ? m.access_noTemporarySays() : m.queue_noMatchSays()}
      icon={ShieldPlusIcon}
      onClear={go.clear}
    />
  )
}

export function TemporaryPanel({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: Staff
  go: StaffGo
  onOpen: (userId: string) => void
  onDeed: (deed: StaffDeed) => void
}) {
  const { temporary, place, over, now, batch } = work
  const failures = useLoadFailure()
  const spans = useStageSpans(batch.id)
  const page = temporary.data
  const items = page?.items ?? []
  const filter = temporaryFilterAt(place)
  const taking = useStaffPicks({
    rows: items,
    total: page?.total ?? 0,
    filter,
    idOf: (row: TemporaryDto) => row.holding.sourceId ?? '',
    nameOf: (row: TemporaryDto) => row.person.name,
    may: (row) => row.mine && row.state !== 'over',
  })
  const { chosen } = taking
  const appointments =
    chosen === null
      ? { sourceIds: [] }
      : chosen.every === null
        ? { sourceIds: [...chosen.ids] }
        : { every: chosen.every.filter, except: [...chosen.every.except] }
  const columns: readonly PlainColumn[] = [
    { key: 'who', name: m.access_columnPerson(), width: 196 },
    { key: 'post', name: m.access_columnPosts(), width: 186 },
    { key: 'span', name: m.access_columnUntil(), head: <StageHeads spans={spans} /> },
    { key: 'acts', name: m.people_acts(), width: 168, spoken: true },
  ]
  return (
    <>
      <FolioBody xstyle={styles.body} data-testid="temporary-body">
        <AsyncSection
          pending={temporary.isPending && !temporary.isError}
          error={temporary.isError && page === undefined ? failures.of(temporary.error) : null}
          retrying={temporary.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void temporary.refetch()}
          skeleton={<WaitingPlain columns={columns} boxes tall height={59} />}
          xstyle={styles.fill}
        >
          {page === undefined ? null : page.total === 0 ? (
            <NoTemporary work={work} go={go} />
          ) : (
            <PlainTable
              label={m.access_tabTemporary()}
              columns={columns}
              width={820}
              tall
              rows={items}
              rowKey={(row) => row.holding.assignmentId}
              picks={taking.picks}
              mayPick={(row) => row.mine && row.state !== 'over'}
              stale={temporary.isPlaceholderData}
              onOpen={(row) => onOpen(row.person.userId)}
              cell={(row, column) => {
                switch (column) {
                  case 'who':
                    return (
                      <StaffName
                        person={row.person}
                        sought={place.search}
                        under
                        onOpen={() => onOpen(row.person.userId)}
                      />
                    )
                  case 'post':
                    return (
                      <>
                        <span {...stylex.props(styles.line, styles.cut)}>
                          {row.holding.roleName}
                        </span>
                        <span {...stylex.props(styles.under, styles.cut)}>
                          {unitWord(row.holding)}
                        </span>
                      </>
                    )
                  case 'span':
                    return (
                      <>
                        <StageBar row={row} spans={spans} now={now} />
                        <TemporarySays row={row} now={now} />
                      </>
                    )
                  default:
                    return <TemporaryKeys row={row} over={over} onDeed={onDeed} />
                }
              }}
            />
          )}
        </AsyncSection>
      </FolioBody>
      {page !== undefined && (
        <ListFoot
          page={page.page}
          size={STAFF_ROWS}
          total={page.total}
          moves={{ go: ({ page: to }) => go.toPage(to ?? 1) }}
          label={m.access_temporaryPages()}
          shown={m.access_shownItems}
          picked={chosen === null ? null : m.access_pickedItems({ count: chosen.many })}
          onDrop={taking.drop}
        >
          {chosen !== null && (
            <>
              {taking.takeAll !== null && (
                <Button variant="ghost" size="sm" onClick={taking.takeAll}>
                  {m.access_takeAllItems({ count: page.total })}
                </Button>
              )}
              {!over && (
                <PickedKey
                  name={m.access_actExtended()}
                  onPress={() => onDeed({ kind: 'until', appointments })}
                />
              )}
              <PickedKey
                name={m.access_actDismissed()}
                onPress={() => onDeed({ kind: 'revoke', appointments })}
              />
            </>
          )}
        </ListFoot>
      )}
    </>
  )
}
