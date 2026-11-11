'use client'
import { keepPreviousData } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import { usersPageActions, type UsersPageActionsContext } from '@qualy/ui-contract'
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRightIcon, PlusIcon } from 'lucide-react'
import {
  isRecordId,
  PageLink,
  useApiQuery,
  useLoadFailure,
  usePageAvailable,
  usePageHref,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  UiSlot,
} from '@qualy/web-runtime'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { authTerms } from '@qualy/auth-contract/terms'

import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { AsyncSection } from '@qualy/ui/admin'
import { ResourceState } from '@qualy/ui/resource-state'
import {
  BandAction,
  BandActions,
  Card,
  CardEmpty,
  CardFoot,
  CardHead,
  Cell,
  ResizableSplit,
  Screen,
  SearchField,
  Status,
  Table,
  TableHead,
  TableRow,
  TableSkeleton,
} from '@qualy/ui/screen'
import { Pager } from '@qualy/ui/pager'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Spinner } from '@qualy/ui/spinner'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { AtWidth } from '@qualy/ui/at-width'
import { ChevronRightIcon } from 'lucide-react'
import { DetailSheet } from '@qualy/ui/screen'

import { NewUserForm } from './NewUserForm.tsx'
import { UnitPath } from './users/UnitPath.tsx'
import { UserJump } from './users/UserJump.tsx'
import { UnitTree, type UnitNode } from './users/UnitTree.tsx'
import { rememberRoster } from './users/roster-address.ts'
import { USERS_PAGE_SIZE, usersFilterOf } from './users-place.ts'
import { authApi } from '../api.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// People are administered where they stand, so the screen reads left to
// right: the unit you are looking at, and the people standing there. The
// roster's own heading says which unit and how many, so the two halves never
// have to be read against each other to know what the list is a list of.
//
// A row is the way to the person's own page, which is where anything is done
// to them; the mark at its end looks at them beside the roster instead, for
// the reader who only wants to check who this is. The roster is walked by
// page number, because somebody administering a thousand people goes to the
// last page and back, and "load more" fifty at a time is not going anywhere.
//
// The unit, the scope, the filters and the open person all live in the query
// string: exactly the state somebody wants back after a reload, or in a link
// sent to a colleague.
// radix refuses an empty select value, and "every type" is a real choice
// rather than the absence of one
const ALL_TYPES = 'all'

/** people to a page */
const PAGE_SIZE = USERS_PAGE_SIZE

const styles = stylex.create({
  // never squeezed to a square: the band it sits in holds a name, a count
  // and a filter or two, and a field that gave way to them stopped being a
  // field anybody could read what they had typed in
  // A card is a sheet saying "this much is one thing". On a phone each of
  // these IS the whole of its part of the page, so the sheet says nothing
  // and costs a margin and a rule on each side of every row.
  bare: {
    borderRadius: { default: 14, [breakpoints.phone]: 0 },
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}, 0 1px 2px rgb(0 0 0 / 0.04)`,
      [breakpoints.phone]: 'none',
    },
    marginInline: { default: null, [breakpoints.phone]: -16 },
  },
  go: {
    display: 'inline-flex',
    justifySelf: 'end',
    // the last two columns are its own now that the standing has moved up
    gridColumn: '2 / -1',
    gridRow: '1 / 3',
    alignItems: 'center',
    color: tokens.mutedForeground,
  },
  goGlyph: { width: 14, height: 14 },
  searchBox: {
    width: { default: '13rem', [breakpoints.phone]: '100%' },
    flexShrink: { default: 0, [breakpoints.phone]: 1 },
  },
  // On a phone the two filters share the line the search box left them, and
  // they take the whole of it: a pair of controls ending two thirds of the
  // way across reads as a row that failed to load the rest of itself.
  typeFilter: {
    width: { default: '8.5rem', [breakpoints.phone]: 'auto' },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexShrink: 0,
    flexBasis: { default: null, [breakpoints.phone]: '0%' },
  },
  away: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  // the third filter, drawn as one, taking its share of the line at a
  // phone's width
  standing: {
    width: { default: '9rem', [breakpoints.phone]: 'auto' },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexShrink: 0,
    flexBasis: { default: null, [breakpoints.phone]: '0%' },
  },
  unitLink: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 4,
    color: 'inherit',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
  },
  unitLinkIcon: { width: 13, height: 13, flexShrink: 0, color: tokens.mutedForeground },
  // A line, not a sheet: it says which unit the roster below is of, and a
  // card around one line on a phone is two margins and a rule spent on
  // saying that one line is one line.
  unitSwitch: {
    display: 'flex',
    width: '100%',
    minHeight: 48,
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 14, [breakpoints.phone]: 0 },
    paddingBlock: { default: 8, [breakpoints.phone]: 12 },
    // with no sheet around either of them, one rule is what keeps the unit
    // from reading as the first row of the roster under it
    borderBottomWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBottomStyle: 'solid',
    borderBottomColor: { default: 'transparent', [breakpoints.phone]: tokens.divider },
    borderWidth: 0,
    borderRadius: { default: 12, [breakpoints.phone]: 0 },
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}, 0 1px 2px rgb(0 0 0 / 0.04)`,
      [breakpoints.phone]: 'none',
    },
    fontFamily: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    cursor: 'pointer',
  },
  unitSwitchWords: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 1 },
  unitSwitchName: { fontSize: 14, fontWeight: 600 },
  unitSwitchNote: { fontSize: 11.5, color: tokens.mutedForeground },
  unitSwitchGo: { flexShrink: 0, fontSize: 13, color: tokens.surfaceMutedForeground },
})

/** how wide a name reads: a han character is one em, anything else a little over half */
const emsOf = (text: string) =>
  [...text].reduce(
    (sum, char) => sum + (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char) ? 1 : 0.58),
    0,
  )

export default function UsersPage() {
  const query = useApiQuery(authApi)

  const describe = useLoadFailure()
  const businessNo = useTerm(authTerms.businessNumber)
  const [anchor] = usePageQueryState('anchor')
  const [scope] = usePageQueryState('scope', 'subtree')
  const [typeFilter] = usePageQueryState('type')
  const [search] = usePageQueryState('q')
  // an address from when a person opened in a panel beside the list: the
  // panel is gone, their own page is where they are looked at now
  const [linkedUserId] = usePageQueryState('user')
  // which standing the roster is showing; in good standing unless asked
  const [standingParam] = usePageQueryState('standing')
  const standing: 'active' | 'disabled' | 'any' =
    standingParam === 'any' || standingParam === 'disabled' ? standingParam : 'active'
  const [pageParam, setPageParam] = usePageQueryState('page')
  const page = Math.max(1, Number.parseInt(pageParam, 10) || 1)
  const navigate = usePageNavigate()
  const write = usePageQueryUpdate()
  const structureHref = usePageHref('org/page')
  // Below the width where the tree and the roster sit side by side, the
  // tree is not a column - it is a line saying which unit the roster is of,
  // and a sheet to change it.
  //
  // The width is the ROSTER's, not the tree's. Measured from what the roster
  // holds: a name, a number, a unit path, a standing and a count, plus the
  // page's own gutters, want about a thousand pixels; the tree wants nearly
  // three hundred more. Between those two figures the split handed the tree
  // its column and squeezed everything else - "including everyone below,
  // 1004 people" set one character to a line, the standing column narrower
  // than its own word, and the mark at the end of each row pushed off the
  // table altogether.
  const phone = useIsBelow(1280)
  /** where a row becomes a name with its facts under it, as the table itself folds */
  const stacked = useIsBelow(768)
  const [pickingUnit, setPickingUnit] = useState(false)
  const [draft, setDraft] = useState(search)
  const [creating, setCreating] = useState(false)
  const detailOpen = usePageAvailable('auth/user-detail')
  useEffect(() => {
    if (!detailOpen || linkedUserId === '' || !isRecordId(linkedUserId)) return
    navigate('auth/user-detail', { params: { userId: linkedUserId }, replace: true })
  }, [detailOpen, linkedUserId, navigate])

  // one call gives the units this caller may see, the types they may hand
  // out, and the tree the left pane draws - no permission beyond its own
  const options = useQuery(query.identity.getUserOptions.queryOptions({ query: {} }))
  const nodes = useMemo(() => options.data?.nodes ?? [], [options.data])
  // the first unit stands open until another is picked: a roster of nobody,
  // waiting to be told whose, says nothing
  const active = nodes.find((entry) => entry.orgNodeId === anchor) ?? nodes[0]
  const userTypes = options.data?.userTypes ?? []
  const within: 'self' | 'subtree' = scope === 'self' ? 'self' : 'subtree'
  const addressed: Readonly<Record<string, string>> = {
    anchor,
    scope,
    type: typeFilter,
    q: search,
    standing: standingParam,
    page: pageParam,
  }

  // typing should not fire a request per keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      if (draft !== search) write({ q: draft, page: '' })
    }, 300)
    return () => clearTimeout(timer)
  }, [draft, search, write])

  // the question as the server drawing the page asks it too (users-place.ts)
  const { filter } = usersFilterOf((key) => addressed[key] ?? '', nodes)
  const users = useQuery({
    ...query.identity.listUsers.queryOptions({ query: filter }),
    enabled: active !== undefined,
    // the rows of the page being left stay up until the next one arrives, so
    // turning a page does not blank the table
    placeholderData: keepPreviousData,
  })
  const rows = users.data?.items ?? []
  const total = users.data?.total ?? 0
  // A different question starts at its first page. Both keys go in one write:
  // two address writes from one press race, and the second drops the first.
  const asking = (key: 'anchor' | 'scope' | 'type' | 'standing') => (value: string) =>
    write({ [key]: key === 'scope' && value === 'subtree' ? '' : value, page: '' })

  // where this roster is, for the way back from somebody's own page
  useEffect(
    () => rememberRoster(window.location.search),
    [anchor, scope, typeFilter, search, standingParam, pageParam],
  )

  // each unit with what kind it is and how many it holds, alone and with
  // everything under it: the tree shows whichever reading the scope asks for
  const units = useMemo((): readonly UnitNode[] => {
    const kindOf = new Map((options.data?.orgTypes ?? []).map((type) => [type.id, type.name]))
    const under = new Map<string, string[]>()
    for (const entry of nodes) {
      if (entry.parentId !== null) {
        under.set(entry.parentId, [...(under.get(entry.parentId) ?? []), entry.orgNodeId])
      }
    }
    const own = new Map(nodes.map((entry) => [entry.orgNodeId, entry.userCount]))
    const totals = new Map<string, number>()
    const totalOf = (id: string): number => {
      const known = totals.get(id)
      if (known !== undefined) return known
      const total =
        (own.get(id) ?? 0) + (under.get(id) ?? []).reduce((sum, child) => sum + totalOf(child), 0)
      totals.set(id, total)
      return total
    }
    return nodes.map((entry) => ({
      id: entry.orgNodeId,
      name: entry.name,
      parentId: entry.parentId,
      sortOrder: entry.sortOrder,
      kind: kindOf.get(entry.orgTypeId) ?? '',
      own: entry.userCount,
      total: totalOf(entry.orgNodeId),
    }))
  }, [nodes, options.data?.orgTypes])
  const activeUnit = units.find((unit) => unit.id === active?.orgNodeId)

  // Where somebody stands, relative to the unit on show: the roster is
  // already about that unit, so repeating everything above it on every row
  // only pushes the part that differs off the end of the cell. Somebody
  // standing at the unit itself is said to stand there.
  const byId = useMemo(() => new Map(nodes.map((entry) => [entry.orgNodeId, entry])), [nodes])
  const stepsTo = (nodeId: string) => {
    const steps: { id: string; name: string }[] = []
    for (let at = byId.get(nodeId); at; at = at.parentId ? byId.get(at.parentId) : undefined) {
      if (at.orgNodeId === active?.orgNodeId && steps.length > 0) break
      steps.unshift({ id: at.orgNodeId, name: at.name })
    }
    return steps
  }
  // as wide as the longest name on this page and no wider
  const nameWidth = `${String(
    Math.min(14, Math.max(4, ...rows.map((user) => emsOf(user.displayName)))) * 0.79 + 0.4,
  )}rem`

  return (
    <Screen
      title={m.users_title()}
      description={m.users_hint()}
      size="broad"
      actions={
        <BandActions
          moreLabel={m.action_more()}
          primary={
            active?.manageable && (
              <BandAction
                variant="primary"
                icon={<PlusIcon aria-hidden />}
                onSelect={() => setCreating(true)}
              >
                {m.users_new()}
              </BandAction>
            )
          }
          rest={
            <>
              <UserJump
                rootNodeId={(nodes.find((entry) => entry.parentId === null) ?? nodes[0])?.orgNodeId}
                businessNo={businessNo}
              />
              {/* whatever else can be done with people as a whole, by
                  whoever offers it: an import, an export */}
              <UiSlot
                token={usersPageActions}
                context={
                  { anchorNodeId: active?.orgNodeId ?? null } satisfies UsersPageActionsContext
                }
              />
            </>
          }
        />
      }
    >
      {options.isError && options.data === undefined ? (
        // the units could not be read, which says nothing about whether the
        // reader administers any: one state, with another try
        <AsyncSection
          pending={false}
          error={describe.of(options.error)}
          framed
          retrying={options.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void options.refetch()}
        >
          {null}
        </AsyncSection>
      ) : !options.isPending && nodes.length === 0 ? (
        <ResourceState
          kind="denied"
          size="section"
          framed
          data-testid="users-no-anchors"
          title={m.users_noAnchors()}
          description={m.users_noAnchorsHint()}
        />
      ) : (
        <ResizableSplit
          preference="users-tree-width"
          handleLabel={m.users_resizeTree()}
          side={
            <>
              <AtWidth below={1280}>
                <button
                  type="button"
                  data-testid="unit-switch"
                  {...stylex.props(styles.unitSwitch)}
                  onClick={() => setPickingUnit(true)}
                >
                  <span {...stylex.props(styles.unitSwitchWords)}>
                    <span {...stylex.props(styles.unitSwitchName)}>{active?.name ?? ''}</span>
                    {activeUnit !== undefined && (
                      <span {...stylex.props(styles.unitSwitchNote)}>
                        {(within === 'self'
                          ? m.users_rosterWithinSelf
                          : m.users_rosterWithinSubtree)({
                          count: within === 'self' ? activeUnit.own : activeUnit.total,
                        })}
                      </span>
                    )}
                  </span>
                  <span {...stylex.props(styles.unitSwitchGo)}>{m.users_unitChange()}</span>
                  <ChevronRightIcon aria-hidden {...stylex.props(styles.unitLinkIcon)} />
                </button>
              </AtWidth>
              <AtWidth from={1280}>
                <UnitTree
                  units={units}
                  openId={active?.orgNodeId ?? null}
                  scope={within}
                  onOpen={asking('anchor')}
                  onScope={asking('scope')}
                />
              </AtWidth>
            </>
          }
        >
          <Card data-testid="roster" xstyle={styles.bare}>
            <CardHead
              title={
                <>
                  <AtWidth as="span" below={1280}>
                    {m.users_title()}
                  </AtWidth>
                  <AtWidth as="span" from={1280}>
                    {structureHref === undefined || active === undefined ? (
                      (active?.name ?? '')
                    ) : (
                      <PageLink
                        page="org/page"
                        search={{ node: active.orgNodeId }}
                        title={m.users_openInStructure()}
                        className={stylex.props(styles.unitLink).className}
                      >
                        {active.name}
                        <ArrowUpRightIcon aria-hidden {...stylex.props(styles.unitLinkIcon)} />
                      </PageLink>
                    )}
                  </AtWidth>
                </>
              }
              sub={
                // on a phone the line above already says which unit and how many
                activeUnit === undefined ? undefined : (
                  <AtWidth as="span" from={1280}>
                    <span
                      data-testid="roster-scope"
                      data-scope={within}
                      data-people={within === 'self' ? activeUnit.own : activeUnit.total}
                    >
                      {(within === 'self' ? m.users_rosterWithinSelf : m.users_rosterWithinSubtree)(
                        {
                          count: within === 'self' ? activeUnit.own : activeUnit.total,
                        },
                      )}
                    </span>
                  </AtWidth>
                )
              }
            >
              {users.isFetching && !users.isPending && (
                <Spinner
                  aria-label={commonMessages.state_loading()}
                  className={stylex.props(styles.away).className}
                />
              )}
              <SearchField
                name="users-search"
                value={draft}
                onChange={setDraft}
                label={m.users_searchPeople({ businessNo })}
                xstyle={styles.searchBox}
              />
              <Select
                value={typeFilter === '' ? ALL_TYPES : typeFilter}
                onValueChange={(next) => asking('type')(next === ALL_TYPES ? '' : next)}
              >
                <SelectTrigger aria-label={m.users_typeFilter()} xstyle={styles.typeFilter}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_TYPES}>{m.users_typeFilterAll()}</SelectItem>
                  {userTypes.map((type) => (
                    <SelectItem key={type.id} value={type.id}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* The standing being shown, said as the standing rather than
                  as what a press would do to the list. In good standing
                  unless asked, because that is who a roster is about. */}
              <Select
                value={standing}
                onValueChange={(next) => asking('standing')(next === 'active' ? '' : next)}
              >
                <SelectTrigger
                  aria-label={m.users_standingFilter()}
                  data-testid="roster-standing"
                  xstyle={styles.standing}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{m.users_standingActive()}</SelectItem>
                  <SelectItem value="disabled">{m.users_standingDisabled()}</SelectItem>
                  <SelectItem value="any">{m.users_standingAny()}</SelectItem>
                </SelectContent>
              </Select>
            </CardHead>

            <AsyncSection
              pending={options.isPending || (users.isPending && active !== undefined)}
              error={users.isError ? describe.of(users.error) : null}
              retrying={users.isFetching}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void users.refetch()}
              skeleton={<TableSkeleton />}
            >
              {/* a number, a kind and a unit read as one line; a fact that
                  runs out of room loses its end rather than the row gaining
                  a line for half a unit's name */}
              {/* the last column is the stacked row's mark that it opens */}
              <Table
                columns={`8.5rem ${nameWidth} 5.5rem minmax(0, 1fr) 4.5rem${stacked ? ' 1.75rem' : ''}`}
                facts="line"
              >
                <TableHead>
                  <span>{businessNo}</span>
                  <span>{m.users_columnName()}</span>
                  <span>{m.users_columnType()}</span>
                  <span>{m.users_columnUnit()}</span>
                  <span>{m.users_columnStatus()}</span>
                  {stacked && <span />}
                </TableHead>
                {rows.length === 0 ? (
                  <CardEmpty>{m.users_empty()}</CardEmpty>
                ) : (
                  rows.map((user) => (
                    <TableRow
                      key={user.id}
                      height="compact"
                      nested
                      onOpen={() => navigate('auth/user-detail', { params: { userId: user.id } })}
                      data-testid="roster-row"
                      data-user-status={user.status}
                    >
                      {/* across a table the number leads, because that is what the
                          list is sorted by; stacked, a row is a name with
                          its facts under it */}
                      {stacked ? (
                        <>
                          {/* Most people are in good standing, so saying so
                              on every row says nothing - and it cost the row
                              a column. Only what is NOT ordinary is marked,
                              beside the name it is true of. */}
                          <Cell lead>
                            {user.displayName}
                            {user.status !== 'active' && (
                              <Status tone="bad">{m.badge_disabled()}</Status>
                            )}
                          </Cell>
                          <Cell
                            numeric
                            unlabelled
                            tone={user.businessNo === null ? 'quiet' : 'muted'}
                          >
                            {user.businessNo ?? m.person_noBusinessNo({ businessNo })}
                          </Cell>
                        </>
                      ) : (
                        <>
                          <Cell lead numeric tone={user.businessNo === null ? 'quiet' : 'plain'}>
                            {user.businessNo ?? m.person_noBusinessNo({ businessNo })}
                          </Cell>
                          <Cell tone="plain">{user.displayName}</Cell>
                        </>
                      )}
                      {/* a student number, a kind of person and a unit read
                          as themselves wherever they appear; stacked, they
                          need no column word in front of them, only a
                          hairline saying where one ends */}
                      <Cell unlabelled>{user.userType.name}</Cell>
                      {
                        // Stacked, the chain is most of the line and the
                        // last rung is the only part that tells two people
                        // apart - everything above it is the unit the
                        // roster is already showing. The whole address is
                        // on the person's own page.
                        <UnitPath
                          steps={
                            stacked
                              ? [{ id: user.primaryOrgNode.id, name: user.primaryOrgNode.name }]
                              : stepsTo(user.primaryOrgNode.id).length > 0
                                ? stepsTo(user.primaryOrgNode.id)
                                : [{ id: user.primaryOrgNode.id, name: user.primaryOrgNode.name }]
                          }
                          pickLabel={m.users_pickUnit()}
                          onPick={asking('anchor')}
                          plain={stacked}
                        />
                      }
                      {/* Across a table the standing is a column like any
                          other; stacked it has moved up beside the name, and
                          the cell stays as the empty one it is - it is what
                          tells the row where its facts end and what it is
                          scanned by begins. */}
                      <Cell narrow="end" unlabelled>
                        {!stacked && (
                          <Status tone={user.status === 'active' ? 'plain' : 'bad'}>
                            {(user.status === 'disabled'
                              ? m.badge_disabled
                              : m.users_statusActive)()}
                          </Status>
                        )}
                      </Cell>
                      {/* stacked, the row itself is the way in, and the
                          mark at its end says so - standing against the
                          whole row rather than at the end of its second
                          line, so a column of them reads straight down */}
                      {stacked && (
                        <span aria-hidden {...stylex.props(styles.go)}>
                          <ChevronRightIcon {...stylex.props(styles.goGlyph)} />
                        </span>
                      )}
                    </TableRow>
                  ))
                )}
              </Table>
              <CardFoot>
                <Pager
                  testId="roster-pager"
                  label={m.users_pager()}
                  page={users.data?.page ?? page}
                  pageSize={PAGE_SIZE}
                  total={total}
                  disabled={users.isFetching}
                  summary={m.users_pageSummary({
                    from: total === 0 ? 0 : ((users.data?.page ?? page) - 1) * PAGE_SIZE + 1,
                    to: ((users.data?.page ?? page) - 1) * PAGE_SIZE + rows.length,
                    total,
                  })}
                  onPage={(next) => {
                    setPageParam(next === 1 ? '' : String(next))
                    // The pager is at the FOOT of the list, so a press left
                    // the reader looking at the foot of the next page - at
                    // its last rows, with the first fifty above them unseen.
                    document
                      .querySelector('[data-testid="roster"]')
                      ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                  }}
                />
              </CardFoot>
            </AsyncSection>
          </Card>
        </ResizableSplit>
      )}

      {phone && (
        <DetailSheet
          open={pickingUnit}
          onClose={() => setPickingUnit(false)}
          title={m.users_units()}
          closeLabel={commonMessages.action_close()}
          testId="unit-sheet"
          fill
        >
          <UnitTree
            bare
            units={units}
            openId={active?.orgNodeId ?? null}
            scope={within}
            onOpen={(id) => {
              asking('anchor')(id)
              setPickingUnit(false)
            }}
            onScope={asking('scope')}
          />
        </DetailSheet>
      )}

      {active?.manageable && (
        // only the kinds of person a unit may hold: the api refuses the
        // rest, and a picker offering them turns a rule into an error
        // message. Asked per unit, because the form may be pointed at
        // another one than the roster is showing.
        <NewUserForm
          open={creating}
          onClose={() => setCreating(false)}
          orgNodeId={active.orgNodeId}
          orgNodeName={active.name}
          userTypesAt={(id) => {
            const at = byId.get(id)
            if (at === undefined) return []
            return userTypes.filter(
              (type) =>
                type.placementPolicy.mode === 'unrestricted' ||
                (type.placementPolicy.mode === 'allow-list' &&
                  type.placementPolicy.orgTypeIds.includes(at.orgTypeId)),
            )
          }}
        />
      )}
    </Screen>
  )
}
