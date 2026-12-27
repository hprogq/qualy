import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { WorkflowIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { briefSpan } from '../claims/words.ts'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { Marked } from '@qualy/web-table/marked'
import { type PlainColumn, PlainTable } from '@qualy/web-table/plain-table'
import { usePicks } from '@qualy/web-table/use-picks'
import { appointTo } from './begun.ts'
import type { StaffDeed } from './deeds.ts'
import { STAFF_ROWS } from './reads.ts'
import { rows as styles } from './row-styles.ts'
import { StaffTag } from './StaffName.tsx'
import { isPlain, type StaffGo } from './use-staff-go.ts'
import type { DutyDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { unitWord } from './words.ts'
import { WaitingPlain } from '@qualy/web-table/waiting'
import * as m from '#messages'

// Who reviews for which unit at which step: the ones nobody is there for
// first, then those that soon have nobody, then those with one alone.

const local = stylex.create({
  unit: {
    display: 'block',
    maxWidth: '100%',
    padding: 0,
    borderRadius: 4,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { fontWeight: 500 },
  small: { fontSize: 12.5, lineHeight: '17px' },
  who: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  strong: { fontWeight: 600 },
  waits: { fontWeight: 500 },
  soft: { color: tokens.surfaceMutedForeground },
  add: {
    marginInlineEnd: -10,
    color: tokens.surfaceMutedForeground,
    fontWeight: 400,
  },
})

/** as many reviewers as are all named; of more than that only the first two are */
const NAMED = 3

export function DutyReviewers({ duty }: { duty: DutyDto }) {
  const when = useWhen()
  const { reviewers, off, standing, vacantFrom } = duty
  const names = reviewers.map(({ name }) => name)
  return (
    <>
      <span {...stylex.props(local.who)}>
        <span
          title={names.join(m.records_pause())}
          {...stylex.props(styles.cut, standing === 'vacant' && [styles.lack, local.strong])}
        >
          {standing === 'vacant'
            ? m.access_dutyVacant()
            : names.length > NAMED
              ? m.access_namesMany({
                  named: names.slice(0, NAMED - 1).join(m.records_pause()),
                  count: names.length,
                })
              : names.join(m.records_pause())}
        </span>
        {reviewers.length === 1 && <StaffTag>{m.access_dutySingle()}</StaffTag>}
      </span>
      {vacantFrom !== null && (
        <span {...stylex.props(styles.under, local.small, styles.lack)}>
          {m.access_vacantFrom({ day: when.dayUntil(Date.parse(vacantFrom)) })}
        </span>
      )}
      {off.length > 0 && (
        <span {...stylex.props(styles.under, styles.cut, local.small, styles.lack)}>
          {m.access_offNames({ names: off.map(({ name }) => name).join(m.records_pause()) })}
        </span>
      )}
      {reviewers.length === 1 && reviewers[0]!.own && (
        <span {...stylex.props(styles.under, styles.wrap, local.small, styles.lack)}>
          {m.access_ownClaims({ name: reviewers[0]!.name })}
        </span>
      )}
    </>
  )
}

export function NoDuties({ work, go }: { work: Staff; go: StaffGo }) {
  const plain = isPlain(work.place)
  return (
    <NothingHere
      state={plain ? 'none' : 'narrowed'}
      title={plain ? m.access_noDuties() : m.access_noDutyMatch()}
      says={plain ? m.access_noDutiesSays() : m.queue_noMatchSays()}
      icon={WorkflowIcon}
      onClear={go.clear}
    />
  )
}

export function DutiesPanel({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: Staff
  go: StaffGo
  onOpen: (dutyId: string) => void
  onDeed: (deed: StaffDeed) => void
}) {
  const { duties, place, over, now, contents } = work
  const failures = useLoadFailure()
  const listed = useList()
  const page = duties.data
  const items = page?.items ?? []
  const { picks, picked, drop } = usePicks(items, {
    keyOf: (row) => row.id,
    nameOf: (row) => listed([unitWord(row), row.steps[0] ?? '']),
    scope: [place.unitId, place.search, place.standing].join('\n'),
  })
  // one name may be of several units: the one above tells them apart
  const above = useMemo(() => {
    const units = contents.data?.units ?? []
    const names = new Map(units.map(({ id, name }) => [id, name]))
    const many = new Map<string, number>()
    for (const { name } of units) many.set(name, (many.get(name) ?? 0) + 1)
    return new Map(
      units.flatMap(({ id, name, parentId }) => {
        const up = parentId === null ? undefined : names.get(parentId)
        return (many.get(name) ?? 0) > 1 && up !== undefined ? [[id, up] as const] : []
      }),
    )
  }, [contents.data?.units])
  /** a role is given for one step at a time */
  const alike = new Set(picked.map(({ roles }) => roles.map(({ id }) => id).join('/'))).size === 1
  const columns: readonly PlainColumn[] = [
    { key: 'unit', name: m.access_columnUnit(), width: 240 },
    { key: 'step', name: m.access_columnStep(), width: 150 },
    { key: 'who', name: m.access_columnReviewers() },
    { key: 'people', name: m.access_columnCovers(), width: 74, figure: true },
    { key: 'waiting', name: m.access_columnWaiting(), width: 74, figure: true },
    { key: 'since', name: m.access_columnLongest(), width: 92 },
    ...(over
      ? []
      : [
          {
            key: 'acts',
            name: m.people_acts(),
            width: 100,
            spoken: true,
            figure: true,
          },
        ]),
  ]
  return (
    <>
      <FolioBody xstyle={styles.body} data-testid="duties-body">
        <AsyncSection
          pending={duties.isPending && !duties.isError}
          error={duties.isError && page === undefined ? failures.of(duties.error) : null}
          retrying={duties.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void duties.refetch()}
          skeleton={<WaitingPlain columns={columns} boxes={!over} height={51} />}
          xstyle={styles.fill}
        >
          {page === undefined ? null : page.total === 0 ? (
            <NoDuties work={work} go={go} />
          ) : (
            <PlainTable
              label={m.access_tabDuties()}
              columns={columns}
              width={860}
              rows={items}
              rowKey={(row) => row.id}
              picks={over ? undefined : picks}
              stale={duties.isPlaceholderData}
              onOpen={(row) => onOpen(row.id)}
              cell={(row, column) => {
                const up = row.unitId === null ? undefined : above.get(row.unitId)
                switch (column) {
                  case 'unit':
                    return (
                      <button
                        type="button"
                        data-testid="open-duty"
                        onClick={() => onOpen(row.id)}
                        {...stylex.props(local.unit)}
                      >
                        <span {...stylex.props(styles.line, styles.cut, local.name)}>
                          <Marked text={unitWord(row)} sought={place.search} />
                        </span>
                        {up !== undefined && (
                          <span {...stylex.props(styles.under, styles.cut, local.small)}>{up}</span>
                        )}
                      </button>
                    )
                  case 'step':
                    return (
                      <>
                        <span {...stylex.props(styles.line, styles.cut)}>{row.steps[0]}</span>
                        {row.steps.length > 1 && (
                          <span
                            title={row.steps.slice(1).join(m.records_pause())}
                            {...stylex.props(styles.under, styles.cut, local.small)}
                          >
                            {row.steps.slice(1).join(m.records_pause())}
                          </span>
                        )}
                      </>
                    )
                  case 'who':
                    return <DutyReviewers duty={row} />
                  case 'people':
                    return (
                      <span {...stylex.props(local.soft)}>
                        {m.queue_many({ count: row.people })}
                      </span>
                    )
                  case 'waiting':
                    return (
                      <span
                        {...stylex.props(
                          row.waiting === 0 ? local.soft : local.waits,
                          row.waiting > 0 && row.standing === 'vacant' && styles.lack,
                        )}
                      >
                        {m.queue_many({ count: row.waiting })}
                      </span>
                    )
                  case 'since':
                    return (
                      <span {...stylex.props(local.soft)}>
                        {row.since === null ? '' : briefSpan(now - Date.parse(row.since))}
                      </span>
                    )
                  default:
                    return row.standing === 'vacant' ? (
                      <Button size="sm" onClick={() => onDeed(appointTo([row]))}>
                        {m.access_appoint()}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onDeed(appointTo([row]))}
                        className={stylex.props(local.add).className}
                      >
                        {m.access_add()}
                      </Button>
                    )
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
          label={m.access_dutiesPages()}
          shown={m.access_shownItems}
          picked={picked.length === 0 ? null : m.access_pickedItems({ count: picked.length })}
          onDrop={drop}
        >
          {alike ? (
            <PickedKey
              name={m.access_appointReviewers()}
              onPress={() => onDeed(appointTo(picked))}
            />
          ) : (
            <span {...stylex.props(local.soft)}>{m.access_notAlike()}</span>
          )}
        </ListFoot>
      )}
    </>
  )
}
