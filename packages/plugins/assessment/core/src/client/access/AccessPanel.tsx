import * as stylex from '@stylexjs/stylex'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import { Effect } from 'effect'
import { CheckIcon, MinusIcon, PlusIcon, SearchXIcon, UsersIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { selectKey } from '@qualy/i18n-contract'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection, ConfirmDialog, Feedback } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import {
  Blank,
  Card,
  CardFoot,
  SearchField,
  Table,
  TableHead,
  TableSkeleton,
} from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { assertNever, type UseCaseApiFailure } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  useApi,
  useApiMutation,
  useApiQuery,
  useHydrating,
  useLoadFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { BATCH_STAFF_CODES } from '../../permission-codes.ts'
import { assessmentApi } from '../api.ts'
import { ADMIN_ALERTS_FRESH_MS, adminAlertReads } from '../batch/admin-alert-reads.ts'
import { AccessAdjustDialog } from './AccessAdjustDialog.tsx'
import { AccessSyncDialog } from './AccessSyncDialog.tsx'
import { AccessSyncNotice } from './AccessSyncNotice.tsx'
import { AddStaffDialog } from './AddStaffDialog.tsx'
import { STANDING_WORDS, SubjectRow } from './SubjectRow.tsx'
import type { AccessSelection, AccessSource, AccessSubject } from './model.ts'
import { panelStyles } from './panel-styles.ts'
import { permissionLabel, permissionShort, type StaffCode } from './permissions.ts'
import { useWidth } from './use-width.ts'
import {
  ACCESS_PAGE_SIZE,
  accessQueryOf,
  narrowed,
  useAccessView,
  useAppointRequest,
} from './view.ts'

// Who may work on this round, and on whose authority.
//
// Not a list of roles: a role is the organization's word for what somebody
// generally does, and this page is about what this round accepted of it. The
// two can differ, and the difference is the whole point - so the table says
// what holds today, and everything the organization has changed since waits
// in the notice above until somebody decides on it.
//
// Where there is the width, what each person may do is a grid of the things
// a round hands out, so "who may review here" is read down one column. Narrower it is the same facts as a line of words, and on a phone
// every person is a card of their own.

/**
 * The least width the grid is drawn at: what its columns ask for at their
 * narrowest, the gaps between them and the card's own edges. It is written
 * out in the shapes' styles as well, and moves with the columns.
 */
const MATRIX_AT = 1130

/**
 * Person, role and scope, one column to a capability, and the way to change them.
 *
 * The capabilities take a mark each and no more room than their heads need:
 * what the eye reads along a row is who somebody is and on whose authority,
 * and that is where the width goes.
 */
const MATRIX_COLUMNS = `minmax(8.5rem, 0.9fr) minmax(10.5rem, 1fr) repeat(${String(BATCH_STAFF_CODES.length)}, minmax(4rem, 0.42fr)) 7rem`
/** person, role and scope, what it grants, and the way to change it */
const LIST_COLUMNS = 'minmax(8.5rem, 0.9fr) minmax(0, 1.3fr) minmax(0, 1.2fr) 7rem'

/** the value a select holds for "no narrowing": an empty string is not an item */
const ALL = '*'

const styles = stylex.create({
  page: { display: 'flex', flexDirection: 'column', gap: 16 },
  section: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 12,
    containerType: 'inline-size',
  },
  matrixShape: {
    display: {
      default: 'none',
      '@container (min-width: 1130px)': 'contents',
      [breakpoints.phone]: 'none',
    },
  },
  listShape: {
    display: {
      default: 'contents',
      '@container (min-width: 1130px)': 'none',
      [breakpoints.phone]: 'none',
    },
  },
  cardsShape: { display: { default: 'none', [breakpoints.phone]: 'contents' } },
  // One row from a tablet up; on a phone the search takes a line and the
  // three choices and the way to add somebody pair off under it, two to a
  // line, so none of them is squeezed past its own words.
  toolbar: {
    display: 'flex',
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    gap: 8,
  },
  search: {
    minWidth: { default: '9rem', [breakpoints.phone]: 0 },
    maxWidth: { default: '18rem', [breakpoints.phone]: 'none' },
    width: { default: 'auto', [breakpoints.phone]: '100%' },
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: '12rem', [breakpoints.phone]: 'auto' },
  },
  choice: {
    width: { default: '10rem', [breakpoints.phone]: 'auto' },
    minWidth: { default: '6.5rem', [breakpoints.phone]: 0 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexShrink: 4,
    flexBasis: { default: null, [breakpoints.phone]: 'calc(50% - 4px)' },
  },
  spacer: { flexGrow: 1, display: { default: 'block', [breakpoints.phone]: 'none' } },
  // its own words' width, never less: the choice beside it gives way instead
  add: { flexShrink: 0, flexGrow: { default: 0, [breakpoints.phone]: 1 } },
  addIcon: { width: 15, height: 15 },
  headWord: {
    display: 'block',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    textAlign: 'center',
  },
  // what the grid's two marks mean, once, at its foot
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 4,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  legendItem: { display: 'inline-flex', alignItems: 'center', gap: 5 },
  legendMark: { width: 14, height: 14 },
  legendRule: {
    width: 1,
    height: 12,
    backgroundColor: tokens.divider,
  },
  blank: { minHeight: '18rem', borderWidth: 0 },
})

export function AccessPanel({
  batchId,
  archived,
}: {
  batchId: string
  /**
   * An archived round takes on nobody new and no more of anybody: the
   * server refuses appointing, accepting and lifting a withholding there,
   * so none of them is offered. Taking authority away stays open.
   */
  archived: boolean
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()

  const failures = useLoadFailure()
  const businessNo = useTerm(authTerms.businessNumber)
  const [failure, setFailure] = useState<string | null>(null)
  const [adjusting, setAdjusting] = useState<string | null>(null)
  const [removing, setRemoving] = useState<{ source: AccessSource; subject: AccessSubject } | null>(
    null,
  )
  const [merging, setMerging] = useState(false)
  const [addingStaff, setAddingStaff] = useState(false)
  // sent here to fill a seat: the dialog opens at it
  const [appointing, forgetAppointing] = useAppointRequest()
  const [view, onView] = useAccessView()

  // Typing does not fire a request per keystroke. What the box last asked
  // the address for is remembered, so an address that moves by itself - the
  // back button, a link - moves the box, rather than the box writing its
  // old words back over it.
  const [draft, setDraft] = useState(view.q)
  const asked = useRef(view.q)
  useEffect(() => {
    if (view.q === asked.current) return
    asked.current = view.q
    setDraft(view.q)
  }, [view.q])
  useEffect(() => {
    if (draft === asked.current) return
    const timer = setTimeout(() => {
      asked.current = draft
      onView({ q: draft })
    }, 300)
    return () => clearTimeout(timer)
  }, [draft, onView])

  const access = useQuery({
    ...query.assessment.listAccess.queryOptions({
      params: { batchId },
      query: accessQueryOf(view),
    }),
    // the page being left stays up until the next one arrives, so turning a
    // page or narrowing the list does not blank the table
    placeholderData: keepPreviousData,
  })
  // the counts only: what changed is read a page at a time inside the dialog
  // that offers it, so this page never renders the list
  const summary = useQuery({
    ...query.assessment.previewAccessSync.queryOptions(adminAlertReads(batchId).access),
    staleTime: ADMIN_ALERTS_FRESH_MS,
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: query.assessment.key() })
  const onError = (
    error: UseCaseApiFailure<
      Effect.Error<
        ReturnType<
          | typeof api.assessment.applyAccessSync
          | typeof api.assessment.setAccessDeny
          | typeof api.assessment.addStaff
          | typeof api.assessment.removeStaff
        >
      >
    >,
  ) => {
    switch (error._tag) {
      case 'ASSESSMENT_BATCH_NOT_FOUND':
        setFailure(m.error_batchNotFound())
        return
      case 'ASSESSMENT_BATCH_READ_ONLY':
        setFailure(m.error_batchReadOnly())
        return
      case 'ASSESSMENT_ACCESS_INVALID':
        setFailure(m.error_accessInvalid({ reason: selectKey(error.reason) }))
        return
      default:
        assertNever(error)
    }
  }
  const onMutate = () => setFailure(null)

  const sync = useApiMutation({
    mutationFn: (selection: AccessSelection) =>
      api.assessment.applyAccessSync({ params: { batchId }, payload: selection }),
    onMutate,
    onSuccess: (result: { merged: number; cleared: number }) => {
      setMerging(false)
      toast.success(
        result.merged === 0 && result.cleared > 0
          ? m.toast_lapsedCleared()
          : m.toast_merged({ count: result.merged }),
      )
      void invalidate()
    },
    onError,
  })
  // The dialog decides as a whole; the api states one capability at a time.
  // The difference is sent, so a dialog closed without changing anything
  // sends nothing at all.
  const setDeny = useApiMutation<
    void,
    Effect.Error<ReturnType<typeof api.assessment.setAccessDeny>>,
    {
      userId: string
      was: readonly string[]
      now: readonly string[]
    }
  >({
    mutationFn: async (input) => {
      const changes = [
        ...input.now
          .filter((code) => !input.was.includes(code))
          .map((code) => [code, true] as const),
        ...input.was
          .filter((code) => !input.now.includes(code))
          .map((code) => [code, false] as const),
      ]
      for (const [permission, denied] of changes) {
        await run(
          api.assessment.setAccessDeny({
            params: { batchId, userId: input.userId, permission },
            payload: { denied },
          }),
        )
      }
    },
    onMutate,
    onSuccess: () => {
      setAdjusting(null)
      toast.success(m.toast_adjusted())
      void invalidate()
    },
    onError,
    onSettled: () => void invalidate(),
  })
  const addStaff = useApiMutation({
    mutationFn: (input: {
      userIds: readonly string[]
      orgNodeIds: readonly string[]
      roleId: string
    }) =>
      api.assessment.addStaff({
        params: { batchId },
        payload: {
          userIds: [...input.userIds],
          orgNodeIds: [...input.orgNodeIds],
          roleId: input.roleId,
        },
      }),
    onMutate,
    onSuccess: () => {
      setAddingStaff(false)
      forgetAppointing()
      toast.success(m.toast_staffAdded())
      void invalidate()
    },
    onError,
  })
  const remove = useApiMutation({
    mutationFn: (sourceId: string) => api.assessment.removeStaff({ params: { batchId, sourceId } }),
    onMutate,
    onSuccess: () => {
      setRemoving(null)
      toast.success(m.toast_staffRemoved())
      void invalidate()
    },
    onError,
  })

  const [seat, setSeat] = useState<HTMLElement | null>(null)
  const width = useWidth(seat)
  const phone = useIsBelow(768)
  const shape = phone ? 'cards' : width >= MATRIX_AT ? 'matrix' : 'list'
  // CSS picks the visible shape in server HTML. Measure only to retire
  // hidden trees after hydration, never to replace the first visible layout.
  const drawingAll = useHydrating() || width === 0

  const staff = access.data?.staff ?? []
  const total = access.data?.total ?? 0
  const page = access.data?.page ?? view.page
  const roles = access.data?.roles ?? []
  const subject = staff.find((row) => row.userId === adjusting)
  const lapsedTotal = summary.data?.lapsedTotal ?? 0
  // what removing a source leaves the person with, said before it is done
  const othersRemain =
    removing !== null &&
    removing.subject.sources.some(
      (source) => source.sourceId !== removing.source.sourceId && source.active,
    )

  const toolbar = (
    <div {...stylex.props(styles.toolbar)} data-testid="access-toolbar">
      <SearchField
        name="access-search"
        value={draft}
        onChange={setDraft}
        label={m.roster_search({ businessNo })}
        xstyle={styles.search}
      />
      <Select
        value={view.roleId === '' ? ALL : view.roleId}
        onValueChange={(next) => onView({ roleId: next === ALL ? '' : next })}
      >
        <SelectTrigger
          aria-label={m.access_filterRole()}
          data-testid="access-filter-role"
          xstyle={styles.choice}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{m.access_filterRoleAny()}</SelectItem>
          {roles.map((role) => (
            <SelectItem key={role.id} value={role.id}>
              {role.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={view.permission === '' ? ALL : view.permission}
        onValueChange={(next) => onView({ permission: next === ALL ? '' : (next as StaffCode) })}
      >
        <SelectTrigger
          aria-label={m.access_filterPermission()}
          data-testid="access-filter-permission"
          xstyle={styles.choice}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{m.access_filterPermissionAny()}</SelectItem>
          {BATCH_STAFF_CODES.map((code) => (
            <SelectItem key={code} value={code}>
              {permissionLabel(code)()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={view.standing === '' ? ALL : view.standing}
        onValueChange={(next) =>
          onView({ standing: next === ALL ? '' : (next as keyof typeof STANDING_WORDS) })
        }
      >
        <SelectTrigger
          aria-label={m.access_filterStanding()}
          data-testid="access-filter-standing"
          xstyle={styles.choice}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{m.access_filterStandingAny()}</SelectItem>
          {(Object.keys(STANDING_WORDS) as (keyof typeof STANDING_WORDS)[]).map((standing) => (
            <SelectItem key={standing} value={standing}>
              {STANDING_WORDS[standing]()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span {...stylex.props(styles.spacer)} />
      {!archived && (
        <Button
          size="sm"
          variant="outline"
          className={stylex.props(styles.add).className}
          onClick={() => setAddingStaff(true)}
        >
          <PlusIcon aria-hidden {...stylex.props(styles.addIcon)} />
          {m.access_addStaff()}
        </Button>
      )}
    </div>
  )

  const rowsFor = (shape: 'matrix' | 'list' | 'cards') =>
    staff.map((row) => (
      <SubjectRow
        key={row.userId}
        subject={row}
        shape={shape}
        onAdjust={() => setAdjusting(row.userId)}
        onRemove={(source) => setRemoving({ source, subject: row })}
      />
    ))

  const list =
    staff.length === 0 ? (
      narrowed(view) ? (
        <Card data-testid="access-blank" data-kind="no-match">
          <Blank
            icon={<SearchXIcon />}
            title={m.access_noMatch()}
            xstyle={styles.blank}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraft('')
                  asked.current = ''
                  onView({ q: '', roleId: '', permission: '', standing: '' })
                }}
              >
                {m.access_clearFilters()}
              </Button>
            }
          />
        </Card>
      ) : (
        <Card data-testid="access-blank" data-kind="empty">
          <Blank
            icon={<UsersIcon />}
            title={m.access_empty()}
            {...(archived ? {} : { description: m.access_emptyHint() })}
            xstyle={styles.blank}
            action={
              archived ? undefined : (
                <Button variant="outline" size="sm" onClick={() => setAddingStaff(true)}>
                  <PlusIcon aria-hidden {...stylex.props(styles.addIcon)} />
                  {m.access_addStaff()}
                </Button>
              )
            }
          />
        </Card>
      )
    ) : (
      <Card data-testid="access-staff" data-shape={shape} data-total={total}>
        {(drawingAll || shape === 'cards') && (
          <div {...stylex.props(styles.cardsShape)}>{rowsFor('cards')}</div>
        )}
        {(drawingAll || shape === 'matrix') && (
          <div {...stylex.props(styles.matrixShape)}>
            <Table columns={MATRIX_COLUMNS}>
              <TableHead>
                <span>{m.access_columnPerson()}</span>
                <span>{m.access_columnRoles()}</span>
                {BATCH_STAFF_CODES.map((code) => (
                  <span
                    key={code}
                    title={permissionLabel(code)()}
                    {...stylex.props(styles.headWord)}
                  >
                    {permissionShort(code)()}
                  </span>
                ))}
                <span />
              </TableHead>
              {rowsFor('matrix')}
            </Table>
          </div>
        )}
        {(drawingAll || shape === 'list') && (
          <div {...stylex.props(styles.listShape)}>
            <Table columns={LIST_COLUMNS}>
              <TableHead>
                <span>{m.access_columnPerson()}</span>
                <span>{m.access_columnRoles()}</span>
                <span>{m.access_columnPermissions()}</span>
                <span />
              </TableHead>
              {rowsFor('list')}
            </Table>
          </div>
        )}
        <CardFoot>
          {(drawingAll || shape === 'matrix') && (
            <span {...stylex.props(styles.matrixShape)}>
              {/* a mark alone says nothing to somebody who cannot hover it */}
              <ul
                aria-label={m.access_legend()}
                data-testid="access-legend"
                {...stylex.props(styles.legend)}
              >
                <li data-mark="granted" {...stylex.props(styles.legendItem)}>
                  <CheckIcon
                    aria-hidden
                    {...stylex.props(styles.legendMark, panelStyles.granted)}
                  />
                  {m.access_legendGranted()}
                </li>
                <li data-mark="withheld" {...stylex.props(styles.legendItem)}>
                  <MinusIcon
                    aria-hidden
                    {...stylex.props(styles.legendMark, panelStyles.withheld)}
                  />
                  {m.access_legendWithheld()}
                </li>
              </ul>
              <span aria-hidden {...stylex.props(styles.legendRule)} />
            </span>
          )}
          <Pager
            testId="access-pager"
            label={m.access_pager()}
            page={page}
            pageSize={ACCESS_PAGE_SIZE}
            total={total}
            disabled={access.isFetching}
            summary={m.roster_pageSummary({
              from: (page - 1) * ACCESS_PAGE_SIZE + 1,
              to: (page - 1) * ACCESS_PAGE_SIZE + staff.length,
              total,
            })}
            onPage={(next) => onView({ page: next })}
          />
        </CardFoot>
      </Card>
    )

  return (
    <div {...stylex.props(styles.page)}>
      <Feedback message={failure} />

      <AccessSyncDialog
        batchId={batchId}
        archived={archived}
        open={merging}
        pending={sync.isPending}
        onMerge={(selection) => sync.mutate(selection)}
        onClose={() => setMerging(false)}
      />

      <section ref={setSeat} aria-label={m.access_tab()} {...stylex.props(styles.section)}>
        {toolbar}
        <AsyncSection
          pending={access.isPending}
          error={access.isError ? failures.of(access.error) : null}
          framed
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void access.refetch()}
          skeleton={
            <Card>
              <TableSkeleton rows={6} />
            </Card>
          }
        >
          {list}
        </AsyncSection>
      </section>

      {summary.data && (
        <AccessSyncNotice
          pendingTotal={archived ? 0 : summary.data.pendingTotal}
          lapsedTotal={summary.data.lapsedTotal}
          onOpen={() => setMerging(true)}
        />
      )}

      {/* mounted whether or not it is open: unmounting it the moment the
          answer arrives cuts its closing animation off at the knees */}
      <AccessAdjustDialog
        subject={subject ?? null}
        archived={archived}
        open={subject !== undefined}
        pending={setDeny.isPending}
        onSave={(denied) =>
          subject && setDeny.mutate({ userId: subject.userId, was: subject.denied, now: denied })
        }
        // the one place a lapsed record can be cleared, offered where a
        // reader found there was nothing left to adjust
        {...(lapsedTotal > 0
          ? {
              onReview: () => {
                setAdjusting(null)
                setMerging(true)
              },
            }
          : {})}
        onClose={() => setAdjusting(null)}
      />

      <AddStaffDialog
        batchId={batchId}
        open={(addingStaff || appointing !== null) && !archived}
        pending={addStaff.isPending}
        {...(appointing === null ? {} : { initial: appointing })}
        onAdd={(input) => addStaff.mutate(input)}
        onClose={() => {
          setAddingStaff(false)
          forgetAppointing()
        }}
      />

      <ConfirmDialog
        open={removing !== null}
        // with the unit, where there is one to name: one role held in two
        // classes is two appointments, and the question has to say which
        title={
          removing !== null && removing.source.orgNodeName !== null
            ? m.access_removeTitleAt({
                name: removing.subject.displayName,
                role: removing.source.roleName,
                unit: removing.source.orgNodeName,
              })
            : m.access_removeTitle({
                name: removing?.subject.displayName ?? '',
                role: removing?.source.roleName ?? '',
              })
        }
        description={(othersRemain ? m.access_removeBodyKept : m.access_removeBody)({
          name: removing?.subject.displayName ?? '',
        })}
        confirmLabel={m.access_remove()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        tone="destructive"
        onConfirm={() => removing && remove.mutate(removing.source.sourceId)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  )
}
