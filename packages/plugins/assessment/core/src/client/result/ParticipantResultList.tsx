import * as stylex from '@stylexjs/stylex'
import { SearchXIcon, UsersIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection, Feedback } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import {
  Blank,
  Card,
  CardFoot,
  DetailSheet,
  ResizableSplit,
  StickyFill,
  Table,
  TableHead,
} from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { assessmentApi } from '../api.ts'
import { ADMIN_ALERTS_FRESH_MS, adminAlertReads } from '../batch/admin-alert-reads.ts'
import { RosterFilingsHead } from '../roster/RosterFilings.tsx'
import { RosterNotices } from '../roster/RosterNotices.tsx'
import { RosterScore } from '../roster/RosterScore.tsx'
import { RosterUnitTree } from '../roster/RosterUnitTree.tsx'
import { ScoresNotice } from '../roster/ScoresNotice.tsx'
import { ROSTER_PAGE_SIZE, type RosterView } from '../roster/roster-view.ts'
import { ParticipantRosterRows } from './ParticipantRosterSkeleton.tsx'
import { RosterRow } from './list/RosterRow.tsx'
import { RosterToolbar } from './list/RosterToolbar.tsx'
import { usePlacementDecisions } from './list/use-placement-decisions.tsx'
import { useRosterChanges } from './list/use-roster-changes.tsx'
import { useRosterPage } from './list/use-roster-page.ts'
import { useRosterUnits } from './list/use-roster-units.ts'
import { TWO_COLUMNS } from './list/widths.ts'
import { rosterStyles } from './roster-presentation.ts'

// The roster, walked by page, with where each person stands.
//
// A page is small, because each row carries a current total and a total is
// not a stored number: it is one person's whole account, read and computed
// on request. So the rows come first and the page's totals are asked for
// after, bounded in time and arithmetic by the server; whoever that answer
// does not reach gets a button that asks about them alone. What each
// person's claims are waiting on comes with the rows, counted in sql.
//
// Everything the reader narrows the list by is in the address (roster-view),
// so opening somebody and coming back lands on the same page of the same
// question, and the account opened over it can walk to the next person.

const styles = stylex.create({
  count: {
    fontSize: 13,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
    flexShrink: 0,
    whiteSpace: 'nowrap',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  spacer: { display: { default: 'block', [breakpoints.phone]: 'none' }, flexGrow: 1 },
  unitsSeat: { display: 'flex', minHeight: 0, minWidth: 0, flexGrow: 1, flexDirection: 'column' },
  // the unit the list is narrowed to, where the tree no longer holds it
  offTree: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  offTreeName: { minWidth: 0, overflowWrap: 'anywhere' },
})

export function ParticipantResultList({
  batchId,
  manageable,
  archived,
  view,
  onView,
  onOpen,
}: {
  batchId: string
  /** whether this reader may add people to the round */
  manageable: boolean
  archived: boolean
  /** where the reader is in the list, as the address has it */
  view: RosterView
  onView: (changes: Partial<RosterView>) => void
  onOpen: (participantId: string) => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const businessNo = useTerm(authTerms.businessNumber)
  // the tree folds into one line at a width of its own; the rows stack only
  // on a phone, where the table has no head to line its columns up under
  const narrow = useIsBelow(TWO_COLUMNS)
  const [unitsOpen, setUnitsOpen] = useState(false)

  // whether the organization has anybody elsewhere: the totals ride on the
  // first page, so one row is all this has to fetch to know
  const placementsRead = query.assessment.listParticipantPlacements.queryOptions(
    adminAlertReads(batchId).placements,
  )
  const placements = useQuery({
    ...placementsRead,
    staleTime: ADMIN_ALERTS_FRESH_MS,
    enabled: manageable && !archived,
  })
  // Only the details opened from an admission outcome read this endpoint.
  // Keep that open dialog fresh without fetching review alerts for the list.
  const alertsRead = query.assessment.reviewAlerts.queryOptions({ params: { batchId }, query: {} })

  const roster = useRosterPage(batchId, view, [alertsRead.queryKey, placementsRead.queryKey])
  const { participants, rows, total, page, scores } = roster
  const units = useRosterUnits(batchId, view)
  const changes = useRosterChanges({ batchId, onOpen })
  const placement = usePlacementDecisions(batchId)

  // The pager is at the foot of the list, and the next page is read from its
  // top. The jump waits for the new rows and is instant: a smooth scroll
  // started on the old page was cut short when the rows changed under it.
  const turned = useRef(false)
  const listTop = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = listTop.current
    if (!turned.current || participants.isPlaceholderData || node === null) return
    turned.current = false
    let scroller = node.parentElement
    while (scroller !== null && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement
    }
    const port = scroller?.getBoundingClientRect().top ?? 0
    const under = (scroller && parseFloat(getComputedStyle(scroller).scrollPaddingTop)) || 0
    if (node.getBoundingClientRect().top < port + under) node.scrollIntoView({ block: 'start' })
  }, [participants.isPlaceholderData, rows])

  const treeIn = (bare: boolean) => (
    <RosterUnitTree
      units={units.all}
      loading={units.loading}
      bare={bare}
      selected={view.unit}
      scope={view.scope}
      onSelect={(unit) => onView({ unit })}
      onScope={(scope) => onView({ scope })}
    />
  )

  const narrowed = view.q !== '' || view.unit !== '' || view.status !== '' || view.waiting !== ''
  const list = (
    <section
      ref={listTop}
      aria-label={m.participantResults_tab()}
      {...stylex.props(rosterStyles.listColumn)}
    >
      <RosterToolbar
        view={view}
        unitWord={
          view.unit === '' ? m.roster_unitsAll() : (units.chosenName ?? m.roster_unitChosen())
        }
        offTree={units.offTree}
        busy={participants.isFetching && !participants.isPending}
        onView={onView}
        onUnits={() => setUnitsOpen(true)}
      />
      {units.offTree && (
        <div
          data-testid="roster-unit-off-tree"
          data-unit={view.unit}
          {...stylex.props(styles.offTree)}
        >
          <span {...stylex.props(styles.offTreeName)}>
            {m.roster_unitNarrowed({ unit: units.chosenName ?? m.roster_unitChosen() })}
          </span>
          <Button
            size="xs"
            variant="outline"
            aria-label={m.roster_unitClearLabel()}
            onClick={() => onView({ unit: '' })}
          >
            {m.roster_unitClear()}
          </Button>
        </div>
      )}
      {/* the rows stand without their totals; why, and the way to ask
          for them again, said once above them rather than on each row */}
      {scores.error != null ? (
        <ScoresNotice
          cause="request"
          reason={formatError(scores.error)}
          busy={scores.asking}
          onRetry={scores.askAgain}
        />
      ) : (
        scores.serviceDown && (
          <ScoresNotice
            cause="scoring-unavailable"
            busy={scores.asking}
            onRetry={scores.askAgain}
          />
        )
      )}
      <AsyncSection
        pending={participants.isPending}
        // the list's own failure, when it has nothing to show; a later read
        // that failed keeps the rows it read
        error={
          participants.data === undefined && participants.isError
            ? failures.of(participants.error)
            : null
        }
        retrying={participants.isFetching}
        framed
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void participants.refetch()}
        skeleton={<ParticipantRosterRows />}
      >
        <Card xstyle={rosterStyles.noticeCard} data-testid="roster">
          <div {...stylex.props(rosterStyles.table)}>
            <Table columns="var(--q-roster-columns)">
              <TableHead>
                <span>{businessNo}</span>
                <span>{m.roster_columnName()}</span>
                <RosterFilingsHead />
                <span {...stylex.props(rosterStyles.headEnd)}>{m.roster_columnScore()}</span>
                <span />
              </TableHead>
              {rows.length === 0 ? (
                <Blank
                  size="compact"
                  icon={narrowed ? <SearchXIcon /> : <UsersIcon />}
                  title={(narrowed ? m.roster_noMatch : m.roster_empty)()}
                  description={narrowed ? m.roster_noMatchHint() : undefined}
                />
              ) : (
                rows.map((row) => (
                  <RosterRow
                    key={row.id}
                    row={row}
                    unit={units.pathOf(row.anchorLineage)}
                    onOpen={() => onOpen(row.id)}
                    onStanding={manageable ? () => changes.turn(row) : undefined}
                    score={
                      <RosterScore
                        batchId={batchId}
                        participantId={row.id}
                        name={row.displayName}
                        answer={scores.of.get(row.id)}
                        answeredAt={scores.answeredAt}
                        waiting={scores.waiting}
                        movedAt={roster.movedAt}
                      />
                    }
                  />
                ))
              )}
            </Table>
          </div>
          {total > 0 && (
            <CardFoot>
              <Pager
                testId="roster-pager"
                label={m.roster_pager()}
                page={page}
                pageSize={ROSTER_PAGE_SIZE}
                total={total}
                disabled={participants.isFetching}
                summary={m.roster_pageSummary({
                  from: total === 0 ? 0 : (page - 1) * ROSTER_PAGE_SIZE + 1,
                  to: (page - 1) * ROSTER_PAGE_SIZE + rows.length,
                  total,
                })}
                onPage={(next) => {
                  turned.current = true
                  onView({ page: next })
                }}
              />
            </CardFoot>
          )}
        </Card>
      </AsyncSection>
    </section>
  )

  return (
    <div {...stylex.props(rosterStyles.panel)}>
      {/* The page's name, how many it holds and what can be done to it, on
          one line: the rail already says which section this is, and the bar
          above it which round, so a band saying it again only pushed the
          list down. */}
      <header data-testid="roster-heading" {...stylex.props(rosterStyles.head)}>
        <h1 {...stylex.props(rosterStyles.title)}>{m.participantResults_tab()}</h1>
        {/* how many the list holds, or how many answer what it was asked;
            an empty list says so itself, below */}
        {total > 0 && (
          <span
            data-testid="roster-total"
            data-count={total}
            data-narrowed={narrowed}
            {...stylex.props(styles.count)}
          >
            {(narrowed ? m.roster_matchCount : m.roster_count)({ count: total })}
          </span>
        )}
        <span {...stylex.props(styles.spacer)} />

        {manageable && (
          <span {...stylex.props(rosterStyles.actions)}>
            <Button size="sm" variant="outline" onClick={changes.startImport}>
              {m.roster_import()}
            </Button>
            <Button size="sm" onClick={changes.startAdding}>
              {m.roster_add()}
            </Button>
          </span>
        )}
      </header>
      <Feedback message={changes.failure} />
      <ResizableSplit
        preference="assessment-roster-tree-width"
        handleLabel={m.roster_unitsResize()}
        // Keep the list mounted as the tree folds, retaining its focus and scroll.
        side={<StickyFill>{treeIn(false)}</StickyFill>}
      >
        {list}
      </ResizableSplit>
      {manageable && (
        <RosterNotices
          placements={archived ? null : (placements.data ?? null)}
          onPlacements={placement.open}
        />
      )}

      {narrow && (
        <DetailSheet
          open={unitsOpen}
          onClose={() => setUnitsOpen(false)}
          title={m.roster_units()}
          closeLabel={commonMessages.action_close()}
          testId="roster-unit-sheet"
          fill
        >
          <div {...stylex.props(styles.unitsSeat)}>{treeIn(true)}</div>
        </DetailSheet>
      )}

      {changes.standingDialog}
      {manageable && (
        <>
          {placement.dialog}
          {changes.admissionDialogs}
        </>
      )}
    </div>
  )
}
