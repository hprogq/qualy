import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { ListFoot, PickedKey } from '../table/ListFoot.tsx'
import type { People, StaffDeed } from './deeds.ts'
import { isSought, peopleFilterAt, STAFF_ROWS } from './reads.ts'
import { rows as styles } from './row-styles.ts'
import { StaffTable } from './StaffTable.tsx'
import type { StaffGo } from './use-staff-go.ts'
import { type Taken, useStaffPicks } from './use-staff-picks.ts'
import type { StaffRow } from './dto.ts'
import type { Staff } from './use-staff.ts'
import * as m from '#messages'

// The list of everybody, with what may be done with the ones that are taken.

const local = stylex.create({
  start: { paddingBlock: 44, paddingInline: 28, textAlign: 'center' },
  startName: { fontSize: 16, fontWeight: 600 },
  startSays: { color: tokens.surfaceMutedForeground },
  startKeys: { display: 'flex', justifyContent: 'center', gap: 10, marginBlockStart: 18 },
})

/** a round with steps of review and nobody for any of them */
export function NobodyYet({ work, onDeed }: { work: Staff; onDeed: (deed: StaffDeed) => void }) {
  const told = work.contents.data
  if (work.over || told === undefined || told.duties === 0 || told.vacant < told.duties) return null
  return (
    <div data-testid="nobody-yet" {...stylex.props(local.start)}>
      <div {...stylex.props(local.startName)}>{m.access_noReviewers()}</div>
      <div {...stylex.props(local.startSays)}>{m.access_dutiesNeed({ count: told.duties })}</div>
      <div {...stylex.props(local.startKeys)}>
        <Button variant="outline" onClick={() => onDeed({ kind: 'import' })}>
          {m.access_importList()}
        </Button>
        <Button onClick={() => onDeed({ kind: 'grant', begun: {} })}>{m.access_grant()}</Button>
      </div>
    </div>
  )
}

export function NobodyFound({ go }: { go: StaffGo }) {
  return (
    <NothingHere state="narrowed" title={m.access_nobodyFound()} says={m.queue_noMatchSays()}>
      <Button variant="outline" onClick={go.clear}>
        {m.queue_clear()}
      </Button>
    </NothingHere>
  )
}

type Filter = ReturnType<typeof peopleFilterAt> & { readonly numbers?: string[] }
/** the ones that are taken, as an act is told of them */
const peopleOf = (chosen: Taken<StaffRow, Filter>): People => ({
  whom:
    chosen.every === null
      ? { userIds: [...chosen.ids] }
      : { every: chosen.every.filter, except: [...chosen.every.except] },
  many: chosen.many,
  names: chosen.known.map(({ person }) => person.name),
})

export function StaffPeople({
  work,
  go,
  label,
  onOpen,
  onDeed,
}: {
  work: Staff
  go: StaffGo
  label: string
  onOpen: (userId: string) => void
  onDeed: (deed: StaffDeed) => void
}) {
  const { people, place, over } = work
  const failures = useLoadFailure()
  const page = people.data
  const filter: Filter = {
    ...peopleFilterAt(place),
    ...(place.numbers.length === 0 ? {} : { numbers: [...place.numbers] }),
  }
  const taking = useStaffPicks({
    rows: page?.items ?? [],
    total: page?.total ?? 0,
    filter,
    idOf: (row: StaffRow) => row.person.userId,
    nameOf: (row: StaffRow) => row.person.name,
    may: (row) => !row.person.self,
  })
  const { chosen } = taking
  const some =
    chosen !== null &&
    (chosen.every === null
      ? chosen.known.some(({ holdings }) => holdings.some(({ origin }) => origin === 'explicit'))
      : (page?.counts.states.temporary ?? 0) > 0)
  const taken = chosen === null ? null : peopleOf(chosen)
  const acts: ReactNode = taken !== null && (
    <>
      {taking.takeAll !== null && (
        <Button variant="ghost" size="sm" onClick={taking.takeAll}>
          {m.access_takeAllPeople({ count: page?.total ?? 0 })}
        </Button>
      )}
      <PickedKey
        name={m.access_actOff()}
        onPress={() => onDeed({ kind: 'off', people: taken, code: null })}
      />
      {some && !over && (
        <PickedKey
          name={m.access_actExtended()}
          onPress={() => onDeed({ kind: 'until', appointments: { of: taken.whom } })}
        />
      )}
      {some && (
        <PickedKey
          name={m.access_actDismissed()}
          onPress={() => onDeed({ kind: 'revoke', appointments: { of: taken.whom } })}
        />
      )}
      <PickedKey
        name={m.records_export()}
        onPress={() => onDeed({ kind: 'export', whom: taken })}
      />
    </>
  )
  return (
    <>
      <FolioBody xstyle={styles.body} data-testid="people-body">
        <AsyncSection
          pending={people.isPending && !people.isError}
          error={people.isError && page === undefined ? failures.of(people.error) : null}
          retrying={people.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void people.refetch()}
          xstyle={styles.fill}
        >
          {page !== undefined && (
            <>
              {(page.total > 0 || isSought(place)) && (
                <StaffTable
                  work={work}
                  go={go}
                  page={page}
                  picks={taking.picks}
                  label={label}
                  onOpen={onOpen}
                  onDeed={onDeed}
                />
              )}
              {page.total === 0 && isSought(place) && <NobodyFound go={go} />}
              {!isSought(place) && place.unitId === null && (
                <NobodyYet work={work} onDeed={onDeed} />
              )}
              {page.total === 0 && !isSought(place) && place.unitId !== null && (
                <NothingHere state="none" title={m.access_nobodyHere()} says="" />
              )}
            </>
          )}
        </AsyncSection>
      </FolioBody>
      {page !== undefined && (
        <ListFoot
          page={page.page}
          size={STAFF_ROWS}
          total={page.total}
          moves={{ go: ({ page: to }) => go.toPage(to ?? 1) }}
          label={m.access_peoplePages()}
          shown={m.people_shown}
          picked={taken === null ? null : m.people_picked({ count: taken.many })}
          onDrop={taking.drop}
        >
          {acts}
        </ListFoot>
      )}
    </>
  )
}
