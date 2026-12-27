import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, UsersIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioNote, FolioSheet, HandLine } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Nothing } from '@qualy/ui/nothing'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  peopleActs,
  type PeopleActsContext,
  usersPageActions,
  type UsersPageActionsContext,
} from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, useApi, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { type Column, factsOf } from '@qualy/web-table/column'
import { DataTable } from '@qualy/web-table/data-table'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { Marked } from '@qualy/web-table/marked'
import { numbersIn } from '@qualy/web-table/numbers'
import { type Part, PartLines, type PartTone } from '@qualy/web-table/part-bar'
import { isNarrowed } from '@qualy/web-table/place'
import { Seek } from '@qualy/web-table/seek'
import { lineageOf } from '@qualy/web-table/unit-lines'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { usePicks } from '@qualy/web-table/use-picks'
import { WaitingClaims } from '@qualy/web-table/waiting'
import { orderOf } from '@qualy/table'
import { authApi } from '../../api.ts'
import { type PersonState, stateWords } from '../state-words.ts'
import { ExportKey } from './ExportKey.tsx'
import type { PeopleFrame, PersonLine } from './frame.ts'
import { NewUser } from './NewUser.tsx'
import { numbersListed } from './numbers.ts'
import { NumbersDialog } from './NumbersDialog.tsx'
import type { PeopleAct } from './PeopleDialogs.tsx'
import { PEOPLE_ROWS, peopleRead } from './reads.ts'
import { StateMark } from './StateMark.tsx'
import type { Directory } from './use-directory.ts'
import * as m from '#messages'

// The people at a unit, or all there are: narrowed by how their account
// stands, by any column, by words or by a list of numbers, and changed
// together.

const STATES: readonly (readonly [PersonState, PartTone])[] = [
  ['shut', 'due'],
  ['active', 'ink'],
  ['never', 'past'],
  ['disabled', 'faint'],
]
const ANY = { has: () => true } as unknown as ReadonlySet<string>
const BY_NUMBER = { column: 'name', down: false } as const
/** as many numbers nobody has as are named */
const NAMED = 12

const styles = stylex.create({
  body: { overflowX: 'auto' },
  bleed: { marginInline: `calc(${layout.pageGutter} * -1)` },
  who: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 9 },
  name: { flexShrink: 0, fontWeight: 600 },
  // it opens them, as a press anywhere on the row does, and looks like a name
  opens: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 3,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: 'inherit',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: { color: tokens.mutedForeground },
  soft: { color: tokens.surfaceMutedForeground },
  tail: { display: 'inline-flex', alignItems: 'center', gap: 12, fontSize: 13 },
  under: { color: tokens.mutedForeground },
  hand: { display: { default: 'none', [breakpoints.phone]: 'block' } },
  desk: { display: { default: 'block', [breakpoints.phone]: 'none' } },
})

export function DirectorySheet({
  directory,
  frame,
  waits,
  onAct,
}: {
  directory: Directory
  frame: PeopleFrame
  /** the units and kinds are still on their way: whoever is here already is told with them */
  waits: boolean
  onAct: (act: PeopleAct) => void
}) {
  const { place, moves, list, write, clear, open, ahead, refresh } = directory
  const api = useApi(authApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const when = useWhen()
  const words = useColumnWords('people')
  const number = useTerm(authTerms.businessNumber)
  const [making, setMaking] = useState(false)
  const [finding, setFinding] = useState(false)
  const { table, numbers } = place
  const page = waits ? undefined : list.data
  const people = page?.items ?? []
  const total = page?.total ?? 0
  const sought = table.search.trim()
  const units = useMemo(() => new Map(frame.units.map((unit) => [unit.id, unit])), [frame])
  const unit = table.unitId === null ? undefined : units.get(table.unitId)
  const line = unit === undefined ? [] : lineageOf(units, unit.id)
  const title = unit?.name ?? m.people_all()
  /** by more than the unit that is open */
  const narrowed = numbers.length > 0 || isNarrowed({ ...table, unitId: null })
  const manages = frame.units.some(({ id, manageable }) =>
    unit === undefined ? manageable : manageable && lineageOf(units, id).includes(unit),
  )
  const byKind = table.filter['kind'] !== undefined
  const roles = page?.roles
  const columns = useMemo((): readonly Column[] => {
    const roleNames = new Map((roles ?? []).map(({ id, name }) => [id, name]))
    return [
      { key: 'name', name: m.users_title(), kind: 'person', width: 232, stays: 'start' },
      {
        key: 'unit',
        name: m.people_unit(),
        kind: 'unit',
        width: 192,
        nameOf: (id) => units.get(id)?.name ?? id,
      },
      ...(byKind
        ? [
            {
              key: 'kind',
              name: m.people_unitKind(),
              kind: 'choice',
              width: 116,
              options: frame.orgTypes.map(({ id, name }) => ({ value: id, label: name })),
            } as const,
          ]
        : []),
      {
        key: 'type',
        name: m.field_userType(),
        kind: 'choice',
        width: 112,
        options: frame.userTypes.map(({ id, name }) => ({ value: id, label: name })),
      },
      {
        key: 'role',
        name: m.users_roles(),
        kind: 'state',
        width: 150,
        nameOf: (id) => roleNames.get(id) ?? id,
      },
      { key: 'last', name: m.users_lastSignIn(), kind: 'moment', width: 152 },
      {
        key: 'state',
        name: m.users_columnStatus(),
        kind: 'state',
        width: 120,
        stays: 'end',
        nameOf: (state) => stateWords(state as PersonState),
      },
    ]
  }, [byKind, frame, roles, units])
  const at = (row: PersonLine) => (row.unit.id === table.unitId ? row.unit.name : pathOf(row))
  const pathOf = (row: PersonLine) =>
    lineageOf(units, row.unit.id)
      .map(({ name }) => name)
      .join(' / ')
  const last = (row: PersonLine) =>
    row.lastSignInAt === null ? '' : when.lately(Date.parse(row.lastSignInAt))
  const held = (row: PersonLine) => {
    const [first] = row.roles
    return first === undefined ? null : row.roles.length === 1 ? (
      first.name
    ) : (
      <>
        {first.name}{' '}
        <span {...stylex.props(styles.quiet)}>{m.people_andMore({ count: row.roles.length })}</span>
      </>
    )
  }
  const { picks, picked, drop, rest } = usePicks(people, {
    keyOf: ({ id }) => id,
    nameOf: ({ displayName }) => displayName,
    scope: JSON.stringify([table.search, table.filter, table.unitId, numbers]),
    list: {
      total,
      read: (window) =>
        run(
          api.identity.listPeople({
            query: { ...peopleRead(place, '').query, ...window },
          }),
        ),
    },
  })
  // what the reader may not change is taken along and left out: an act says how many it is of
  const mine = picked.filter(({ manageable }) => manageable)
  const act = (kind: PeopleAct['kind'], of: readonly PersonLine[]) => () =>
    onAct({ kind, people: of, drop })
  const working = mine.filter(({ state }) => state !== 'disabled')
  const resting = mine.filter(({ state }) => state === 'disabled')
  const many = (of: readonly PersonLine[]) =>
    of.length === picked.length ? {} : { many: of.length }

  const states = factsOf(page?.facts ?? [], 'state')
  const parts: readonly Part[] | null =
    page === undefined
      ? null
      : STATES.map(([key, tone]) => ({
          key,
          tone,
          name: stateWords(key),
          many: states.values.find((value) => value.key === key)?.many ?? 0,
        }))
  const chosen = (table.filter['state'] as readonly string[] | undefined) ?? []
  const find = (found: readonly string[]) =>
    write({ no: numbersListed(found).join(','), q: '', f: '', page: '' })
  const seek = (
    <Seek
      alone
      label={m.people_seek({ number })}
      sought={table.search}
      onSeek={(search) => moves.go({ search })}
      take={(text) => {
        const found = numbersIn(text)
        if (found.length > 0) find(found)
        return found.length > 0
      }}
    />
  )
  const adding = manages && (
    <>
      <UiSlot
        token={usersPageActions}
        waitForFirstPaint
        context={
          {
            anchorNodeId: table.unitId,
            onChanged: () => void refresh(),
          } satisfies UsersPageActionsContext
        }
      />
      <Button data-testid="user-new" onClick={() => setMaking(true)}>
        <PlusIcon aria-hidden />
        {m.users_new()}
      </Button>
    </>
  )
  return (
    <FolioSheet>
      <FolioHead
        page={m.users_title()}
        title={waits && table.unitId !== null ? <Words w={104} h={16} /> : title}
        contentsLabel={m.people_choose()}
        {...(line.length > 1
          ? {
              crumb: line
                .slice(0, -1)
                .map(({ name }) => name)
                .join(' / '),
            }
          : {})}
        tools={
          <>
            {seek}
            <ExportKey
              place={place}
              title={title}
              total={total}
              narrowed={narrowed || unit !== undefined}
              onTaken={refresh}
            />
            {adding}
          </>
        }
      >
        <div {...stylex.props(styles.desk)}>
          <PartLines
            ends
            label={m.users_columnStatus()}
            parts={parts}
            chosen={chosen}
            onToggle={(key) => moves.toggle('state', key)}
          >
            <span {...stylex.props(styles.tail)}>
              {narrowed ? (
                <>
                  <span {...stylex.props(styles.quiet)}>{m.people_matching({ count: total })}</span>
                  <button type="button" onClick={clear} {...stylex.props(linkStyles.link)}>
                    {m.people_clear()}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setFinding(true)}
                  {...stylex.props(linkStyles.link)}
                >
                  {m.numbers_title({ number })}
                </button>
              )}
            </span>
          </PartLines>
        </div>
        <div {...stylex.props(styles.hand, styles.bleed)}>
          <PartLines
            hand
            ends
            label={m.users_columnStatus()}
            parts={parts}
            chosen={chosen}
            onToggle={(key) => moves.toggle('state', key)}
          />
        </div>
      </FolioHead>
      <FolioBody xstyle={styles.body} data-testid="people-body">
        {page !== undefined && numbers.length > 0 && page.missing.length > 0 && (
          <FolioNote due data-testid="numbers-missing">
            {m.numbers_missing({
              number,
              count: page.missing.length,
              names: page.missing.slice(0, NAMED).join(m.numbers_and()),
              more: page.missing.length > NAMED ? 'yes' : 'no',
            })}
          </FolioNote>
        )}
        <AsyncSection
          pending={(waits || list.isPending) && !list.isError}
          error={list.isError && page === undefined ? failures.of(list.error) : null}
          retrying={list.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void list.refetch()}
          skeleton={<WaitingClaims columns={columns} />}
        >
          {total === 0 ? (
            narrowed ? (
              <Nothing state="narrowed" title={m.people_noMatch()} data-testid="people-empty">
                <Button variant="outline" onClick={clear}>
                  {m.people_clear()}
                </Button>
              </Nothing>
            ) : (
              <Nothing
                fills
                icon={UsersIcon}
                title={unit === undefined ? m.people_none() : m.people_noneHere()}
                {...(manages ? { says: m.people_noneSays() } : {})}
                data-testid="people-empty"
              >
                {adding}
              </Nothing>
            )
          ) : (
            <>
              <AtWidth from={768}>
                <DataTable
                  table="people"
                  label={title}
                  columns={columns}
                  facts={page?.facts ?? []}
                  people={total}
                  order={
                    table.sort === null
                      ? BY_NUMBER
                      : orderOf(`${table.sort.down ? '-' : ''}${table.sort.column}`, ANY, BY_NUMBER)
                  }
                  moves={moves}
                  words={words}
                  rows={people}
                  rowKey={({ id }) => id}
                  stale={list.isPlaceholderData}
                  onOpen={({ id }) => open(id)}
                  onAhead={({ id }) => ahead(id)}
                  onHide={() => {}}
                  picks={manages ? picks : undefined}
                  cell={(row, { key }) => {
                    switch (key) {
                      case 'name':
                        return (
                          <span {...stylex.props(styles.who)}>
                            <button
                              type="button"
                              onClick={() => open(row.id)}
                              {...stylex.props(styles.name, styles.opens)}
                            >
                              <Marked text={row.displayName} sought={sought} />
                            </button>
                            <span {...stylex.props(styles.cut, styles.quiet)}>
                              {row.businessNo === null ? (
                                m.people_noNumber({ number })
                              ) : (
                                <Marked text={row.businessNo} sought={sought} />
                              )}
                            </span>
                          </span>
                        )
                      case 'unit':
                        return (
                          <span title={at(row)} {...stylex.props(styles.soft)}>
                            {row.unit.name}
                          </span>
                        )
                      case 'kind':
                        return (
                          <span {...stylex.props(styles.soft)}>
                            {
                              frame.orgTypes.find(
                                ({ id }) => id === units.get(row.unit.id)?.orgTypeId,
                              )?.name
                            }
                          </span>
                        )
                      case 'type':
                        return <span {...stylex.props(styles.soft)}>{row.userType.name}</span>
                      case 'role':
                        return (
                          <span title={row.roles.map(({ name }) => name).join(m.numbers_and())}>
                            {held(row)}
                          </span>
                        )
                      case 'last':
                        return <span {...stylex.props(styles.soft)}>{last(row)}</span>
                      default:
                        return <StateMark state={row.state} />
                    }
                  }}
                />
              </AtWidth>
              <AtWidth below={768}>
                {people.map((row) => (
                  <HandLine
                    key={row.id}
                    data-row={row.id}
                    name={<Marked text={row.displayName} sought={sought} />}
                    beside={row.businessNo}
                    under={
                      row.roles.length === 0
                        ? row.unit.name
                        : m.people_line({
                            unit: row.unit.name,
                            roles: row.roles.map(({ name }) => name).join(m.numbers_and()),
                          })
                    }
                    end={row.state === 'active' ? last(row) : <StateMark state={row.state} />}
                    onOpen={() => open(row.id)}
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
          size={PEOPLE_ROWS}
          total={total}
          moves={moves}
          label={m.users_title()}
          shown={m.people_shown}
          picked={picked.length === 0 ? null : m.people_picked({ count: picked.length })}
          rest={rest}
          onDrop={drop}
        >
          <PickedKey name={m.people_move()} {...many(mine)} onPress={act('move', mine)} />
          <UiSlot
            token={peopleActs}
            context={
              {
                people: mine.map(({ id, displayName }) => ({ id, name: displayName })),
                onDone: () => {
                  drop()
                  void refresh()
                },
              } satisfies PeopleActsContext
            }
          />
          <PickedKey name={m.type_act()} {...many(mine)} onPress={act('type', mine)} />
          {(working.length > 0 || resting.length === 0) && (
            <PickedKey name={m.people_disable()} {...many(working)} onPress={act('off', working)} />
          )}
          {resting.length > 0 && (
            <PickedKey name={m.people_enable()} {...many(resting)} onPress={act('on', resting)} />
          )}
          <PickedKey name={m.people_delete()} {...many(mine)} onPress={act('delete', mine)} />
        </ListFoot>
      )}
      {making && (
        <NewUser
          frame={frame}
          unitId={table.unitId}
          usual={factsOf(page?.facts ?? [], 'type').values[0]?.key}
          onMade={refresh}
          onClose={() => setMaking(false)}
        />
      )}
      {finding && (
        <NumbersDialog
          open
          numbers={numbers}
          onFind={(found) => {
            setFinding(false)
            find(found)
          }}
          onClose={() => setFinding(false)}
        />
      )}
    </FolioSheet>
  )
}
