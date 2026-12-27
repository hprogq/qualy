import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { useWhen } from '@qualy/web-runtime/when'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { type PlainColumn, PlainTable } from '@qualy/web-table/plain-table'
import { effectOf } from './change-words.ts'
import { appointFor, giveBack } from './begun.ts'
import { ChoiceHead } from './Choices.tsx'
import type { StaffDeed } from './deeds.ts'
import { KindKeys } from './KindKeys.tsx'
import { Mark } from './Mark.tsx'
import { changesFilterAt, type ChangeKind, STAFF_ROWS } from './reads.ts'
import { rows as styles } from './row-styles.ts'
import { StaffName } from './StaffName.tsx'
import { useStaffActs } from './use-staff-acts.ts'
import { isPlain, type StaffGo, turnedOne } from './use-staff-go.ts'
import { useStaffPicks } from './use-staff-picks.ts'
import type { ChangeDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { codeNames, isLoss, KIND_WORD, unitWord } from './words.ts'
import { WaitingPlain } from '@qualy/web-table/waiting'
import * as m from '#messages'

// What the organization changed about whoever works on the round: what it
// gives, to be taken or not, and what it took back, which has happened and is
// only read.

const local = stylex.create({
  kind: { display: 'flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap' },
  at: { paddingInlineStart: 25 },
})

const KINDS = [
  'granted',
  'widened',
  'narrowed',
  'revoked',
  'expired',
] as const satisfies readonly ChangeKind[]

/** what may still be made of one of them */
const mayOf = ({ kind, state }: ChangeDto) => ({
  accept: !isLoss(kind) && (state === 'pending' || state === 'refused'),
  refuse: !isLoss(kind) && state === 'pending',
  reopen: state === 'refused',
  read: isLoss(kind) && state === 'pending',
})

export function ChangeKinds({ work, go }: { work: Staff; go: StaffGo }) {
  const counts = work.changes.data?.counts.kinds
  if (counts === undefined) return null
  return (
    <KindKeys
      label={m.access_byKind()}
      kinds={KINDS.map((key) => ({ key, name: KIND_WORD[key](), many: counts[key] }))}
      chosen={work.place.kind}
      onChoose={(kind) => go.narrow({ kind: kind ?? '' })}
    />
  )
}

/** the capabilities a change is about, those lost struck through */
export function ChangeCodes({ change }: { change: ChangeDto }) {
  const names = codeNames(change.codes)
  return (
    <span
      title={names.join(m.records_pause())}
      {...stylex.props(styles.line, styles.cut, isLoss(change.kind) && styles.struck)}
    >
      {names.length > 3
        ? m.access_codesMany({
            named: names.slice(0, 3).join(m.records_pause()),
            count: names.length,
          })
        : names.join(m.records_pause())}
    </span>
  )
}

/** what follows from it, or what was made of it, when, by whom and why */
export function ChangeSays({
  change,
  onAppoint,
}: {
  change: ChangeDto
  /** none in a closed round */
  onAppoint: ((change: ChangeDto) => void) | null
}) {
  const when = useWhen()
  const { decided } = change
  if (decided !== null)
    return (
      <>
        <span {...stylex.props(styles.under)}>
          {[when.moment(Date.parse(decided.at)), decided.by ?? ''].join(' ')}
        </span>
        {decided.reason !== null && (
          <span {...stylex.props(styles.under, styles.wrap)}>{decided.reason}</span>
        )}
      </>
    )
  const effect = effectOf(change)
  if (effect === null) return null
  return (
    <span {...stylex.props(styles.under, styles.wrap, styles[effect.tone])}>
      {effect.says}
      {effect.tone === 'lack' && onAppoint !== null && (
        <button type="button" onClick={() => onAppoint(change)} {...stylex.props(styles.cure)}>
          {m.access_appoint()}
        </button>
      )}
    </span>
  )
}

export function ChangeKeys({
  change,
  work,
  onDeed,
  touch = false,
}: {
  change: ChangeDto
  work: Staff
  onDeed: (deed: StaffDeed) => void
  touch?: boolean
}) {
  const acts = useStaffActs(work)
  if (work.over) return null
  const may = mayOf(change)
  const key = touch ? { className: stylex.props(styles.key).className } : ({ size: 'sm' } as const)
  const one = { ids: [change.id] }
  const keys = [
    may.read && change.unitId !== null
      ? { name: m.access_grant(), go: () => onDeed(giveBack(change)) }
      : null,
    may.read
      ? { name: m.access_madeRead(), go: () => acts.decide({ act: 'read', changes: one }) }
      : null,
    may.refuse
      ? {
          name: m.access_markRefused(),
          go: () => onDeed({ kind: 'refuse', changes: one, many: 1, only: change }),
        }
      : null,
    may.reopen
      ? { name: m.access_actReopened(), go: () => acts.decide({ act: 'reopen', changes: one }) }
      : null,
    may.accept
      ? { name: m.access_accept(), go: () => acts.decide({ act: 'accept', changes: one }) }
      : null,
  ].filter((one) => one !== null)
  if (keys.length === 0) return null
  return (
    <span {...stylex.props(touch ? styles.keys : styles.acts)}>
      {keys.map(({ name, go }) => (
        <Button key={name} variant="outline" {...key} disabled={acts.busy} onClick={go}>
          {name}
        </Button>
      ))}
    </span>
  )
}

export function NoChanges({ work, go }: { work: Staff; go: StaffGo }) {
  const { place } = work
  const plain = isPlain(place)
  return (
    <NothingHere
      state={!plain ? 'narrowed' : place.made === 'pending' ? 'clear' : 'none'}
      title={
        plain
          ? {
              pending: m.access_noPending(),
              refused: m.access_noRefused(),
              accepted: m.access_noAccepted(),
              read: m.access_noRead(),
            }[place.made]
          : m.access_noChangeMatch()
      }
      says={
        plain
          ? {
              pending: m.access_noPendingSays(),
              refused: m.access_noRefusedSays(),
              accepted: m.access_noAcceptedSays(),
              read: m.access_noReadSays(),
            }[place.made]
          : m.queue_noMatchSays()
      }
      icon={HistoryIcon}
      onClear={go.clear}
    />
  )
}

export function ChangesPanel({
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
  const { changes, place, over } = work
  const failures = useLoadFailure()
  const when = useWhen()
  const listed = useList()
  const acts = useStaffActs(work)
  const page = changes.data
  const items = page?.items ?? []
  const filter = changesFilterAt(place)
  const taking = useStaffPicks({
    rows: items,
    total: page?.total ?? 0,
    filter,
    idOf: (row: ChangeDto) => row.id,
    nameOf: (row: ChangeDto) => listed([row.person.name, KIND_WORD[row.kind]()]),
  })
  const { chosen } = taking
  const kinds = page?.counts.kinds
  /** how many of those taken can be answered, and how many only read */
  const able = (which: 'accept' | 'read') =>
    chosen === null
      ? 0
      : chosen.every === null
        ? chosen.known.filter((row) => mayOf(row)[which]).length
        : place.made !== 'pending'
          ? which === 'accept'
            ? chosen.many
            : 0
          : KINDS.reduce(
              (sum, kind) =>
                (place.kind === null || place.kind === kind) && isLoss(kind) === (which === 'read')
                  ? sum + (kinds?.[kind] ?? 0)
                  : sum,
              0,
            )
  const whom =
    chosen === null
      ? { ids: [] }
      : chosen.every === null
        ? { ids: [...chosen.ids] }
        : { every: chosen.every.filter, except: [...chosen.every.except] }
  const roles = page?.counts.roles ?? []
  const shown = place.made === 'pending' || place.made === 'refused'
  const columns: readonly PlainColumn[] = [
    { key: 'who', name: m.access_columnPerson(), width: 192 },
    { key: 'kind', name: m.access_columnChange(), width: 164 },
    {
      key: 'post',
      name: m.access_columnPosts(),
      width: 184,
      head: (
        <ChoiceHead
          name={
            place.roleIds.length === 0
              ? m.access_columnPosts()
              : m.access_rolesChosen({ count: place.roleIds.length })
          }
          heading={m.access_columnRole()}
          choices={roles.map(({ id, name, many }) => ({ key: id, name, many }))}
          chosen={place.roleIds}
          onToggle={(id) => go.narrow({ role: turnedOne(place.roleIds, id) })}
        />
      ),
    },
    { key: 'codes', name: m.access_columnPermissions() },
    ...(shown && !over ? [{ key: 'acts', name: m.people_acts(), width: 206, spoken: true }] : []),
  ]
  return (
    <>
      <ChangeKinds work={work} go={go} />
      <FolioBody xstyle={styles.body} data-testid="changes-body">
        <AsyncSection
          pending={changes.isPending && !changes.isError}
          error={changes.isError && page === undefined ? failures.of(changes.error) : null}
          retrying={changes.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void changes.refetch()}
          skeleton={<WaitingPlain columns={columns} boxes={shown && !over} />}
          xstyle={styles.fill}
        >
          {page === undefined ? null : page.total === 0 ? (
            <NoChanges work={work} go={go} />
          ) : (
            <PlainTable
              label={m.access_tabChanges()}
              columns={columns}
              width={820}
              rows={items}
              rowKey={(row) => row.id}
              picks={over || !shown ? undefined : taking.picks}
              stale={changes.isPlaceholderData}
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
                  case 'kind':
                    return (
                      <>
                        <span {...stylex.props(local.kind)}>
                          <Mark kind={isLoss(row.kind) ? 'lost' : 'offered'} size={18} />
                          {KIND_WORD[row.kind]()}
                        </span>
                        <span {...stylex.props(styles.under, local.at)}>
                          {when.moment(Date.parse(row.happened.at))}
                        </span>
                      </>
                    )
                  case 'post':
                    return (
                      <>
                        <span {...stylex.props(styles.line, styles.cut)}>{row.roleName}</span>
                        <span {...stylex.props(styles.under, styles.cut)}>{unitWord(row)}</span>
                      </>
                    )
                  case 'codes':
                    return (
                      <>
                        <ChangeCodes change={row} />
                        <ChangeSays
                          change={row}
                          onAppoint={over ? null : (change) => onDeed(appointFor(change))}
                        />
                      </>
                    )
                  default:
                    return <ChangeKeys change={row} work={work} onDeed={onDeed} />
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
          label={m.access_changesPages()}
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
              {able('accept') > 0 && (
                <PickedKey
                  name={m.access_accept()}
                  many={able('accept')}
                  onPress={() =>
                    onDeed({ kind: 'accept', changes: whom, many: able('accept'), only: null })
                  }
                />
              )}
              {able('accept') > 0 && place.made === 'pending' && (
                <PickedKey
                  name={m.access_markRefused()}
                  many={able('accept')}
                  onPress={() =>
                    onDeed({
                      kind: 'refuse',
                      changes: whom,
                      many: able('accept'),
                      only: chosen.every === null && chosen.many === 1 ? chosen.known[0]! : null,
                    })
                  }
                />
              )}
              {able('read') > 0 && (
                <PickedKey
                  name={m.access_madeRead()}
                  many={able('read')}
                  onPress={() => {
                    acts.decide({ act: 'read', changes: whom })
                    taking.drop()
                  }}
                />
              )}
              {place.made === 'refused' && (
                <PickedKey
                  name={m.access_actReopened()}
                  many={chosen.many}
                  onPress={() => {
                    acts.decide({ act: 'reopen', changes: whom })
                    taking.drop()
                  }}
                />
              )}
            </>
          )}
        </ListFoot>
      )}
    </>
  )
}
