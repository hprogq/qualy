import { useMemo, useState } from 'react'
import { Effect, Stream } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { toast } from '@qualy/ui/toast'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { dayKeyOf } from '../batch/calendar.ts'
import { useBatchZone } from '../batch/zone.ts'
import { type Option, Options } from '../table/Options.tsx'
import type { TableUnit } from '../table/unit-lines.ts'
import { useUnitTree } from '../table/use-unit-tree.ts'
import type { DeedOn } from './deeds.ts'
import { isSought } from './reads.ts'
import { matchingAt } from './use-people-picks.ts'
import type { Roster } from './use-roster.ts'
import { wholeName } from './units.ts'
import { useAsOf } from './head-words.ts'
import * as m from '#messages'

// Taking a copy of the roster away: whose lines, how much beside each name,
// and on how many sheets or in how many files. How many people it comes to is
// on the key that makes it.

const styles = stylex.create({
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  choice: { display: 'flex', flexDirection: 'column', gap: 8 },
  name: { fontWeight: 500 },
  tree: {
    maxHeight: 220,
    marginBlockStart: -10,
    paddingBlock: 6,
    paddingInline: 6,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
  },
  unit: {
    display: 'flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 8,
    paddingInlineEnd: 8,
    borderRadius: 7,
  },
  inset: (depth: number) => ({ paddingInlineStart: Math.min(depth, 9) * 20 }),
  fold: {
    display: 'grid',
    width: 22,
    height: { default: 28, [breakpoints.phone]: 44 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 14, height: 14, transitionProperty: 'transform', transitionDuration: '160ms' },
  turned: { transform: 'rotate(90deg)' },
  bare: { width: 22, flexShrink: 0 },
  label: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    gap: 9,
    cursor: 'pointer',
  },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  checks: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 16,
    rowGap: 12,
  },
  check: { display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' },
  box: { marginBlockStart: 2, flexShrink: 0 },
  about: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  note: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
})

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const ARCHIVE = 'application/zip'
type Split = 'one' | 'above' | 'unit' | 'files'

const NOBODY: readonly TableUnit[] = []

/** units to tick, a whole branch at once: what is ticked is told by its lowest units */
const useTicked = (units: readonly TableUnit[]) => {
  const [low, setLow] = useState<ReadonlySet<string>>(new Set())
  const lows = useMemo(() => {
    const under = new Map<string, string[]>()
    for (const { id, parentId } of units)
      if (parentId !== null) under.set(parentId, [...(under.get(parentId) ?? []), id])
    const all = new Map<string, readonly string[]>()
    for (const { id } of units.toReversed()) {
      const below = under.get(id)
      all.set(id, below === undefined ? [id] : below.flatMap((one) => all.get(one) ?? []))
    }
    return all
  }, [units])
  const stateOf = (id: string): boolean | 'indeterminate' => {
    const all = lows.get(id) ?? []
    const on = all.filter((one) => low.has(one)).length
    return on === 0 ? false : on === all.length ? true : 'indeterminate'
  }
  // the highest units that are ticked with everything below them
  const covered = new Set<string>()
  const tops = units.filter(({ id, parentId }) => {
    if (parentId !== null && covered.has(parentId)) {
      covered.add(id)
      return false
    }
    if (stateOf(id) !== true) return false
    covered.add(id)
    return true
  })
  return {
    stateOf,
    turn: (id: string) => {
      const next = new Set(low)
      const on = stateOf(id) === true
      for (const one of lows.get(id) ?? [])
        if (on) next.delete(one)
        else next.add(one)
      setLow(next)
    },
    ids: tops.map(({ id }) => id),
    many: tops.reduce((sum, { within }) => sum + within, 0),
  }
}

export function RosterExport({
  open,
  work,
  chosen,
  onClose,
}: {
  open: boolean
  work: Roster
  /** the people somebody took; null where they took none */
  chosen: DeedOn | null
  onClose: () => void
}) {
  const { batch, place, contents, people, begun, now } = work
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const zone = useBatchZone()
  const asOf = useAsOf(work)
  const numberName = useTerm(authTerms.businessNumber)
  const units = contents.data?.units ?? NOBODY
  const tree = useUnitTree(units, null)
  const ticked = useTicked(units)
  const items = useQuery({
    ...query.assessment.listItems.queryOptions({ params: { batchId: batch.id } }),
    enabled: open && begun,
  })
  const unit = units.find(({ id }) => id === place.table.unitId)
  const sought = isSought(place)
  const onList = place.tab !== 'changes' && (sought || unit !== undefined)
  const ranges: readonly Option[] = [
    ...(chosen === null
      ? []
      : [{ value: 'picked', name: m.people_rangePicked(), many: chosen.many }]),
    ...(onList
      ? [
          {
            value: 'list',
            name: sought ? m.people_rangeFound() : unit!.name,
            many: people.data?.total ?? 0,
          },
        ]
      : []),
    ...(tree.all.length > 1
      ? [
          {
            value: 'units',
            name: m.people_rangeUnits(),
            ...(ticked.many === 0 ? {} : { many: ticked.many }),
          },
        ]
      : []),
    { value: 'all', name: wholeName(work), many: contents.data?.people ?? 0 },
  ]
  const [range, setRange] = useState(chosen !== null ? 'picked' : onList ? 'list' : 'all')
  const [parts, setParts] = useState({ points: true, items: false, claims: true })
  const [split, setSplit] = useState<Split>('one')
  const [order, setOrder] = useState<'unit' | 'total'>('unit')
  const [problem, setProblem] = useState<string | null>(null)
  const many =
    range === 'units' ? ticked.many : (ranges.find((one) => one.value === range)?.many ?? 0)
  const type = split === 'files' ? ARCHIVE : SHEET
  const take = useApiMutation({
    mutationFn: () =>
      api.assessment
        .exportRoster({
          params: { batchId: batch.id },
          payload: {
            whom:
              range === 'picked' && chosen !== null
                ? chosen.whom
                : range === 'units'
                  ? { unitIds: ticked.ids }
                  : { matching: range === 'list' ? matchingAt(place) : {} },
            points: begun && parts.points,
            items: begun && parts.items,
            claims: begun && parts.claims,
            split,
            order: begun ? order : 'unit',
          },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type })),
        ),
    onSuccess: (content) => {
      downloadFile({
        filename: fileNameOf(
          [batch.name, m.participantResults_tab(), dayKeyOf(now, zone)],
          split === 'files' ? '.zip' : '.xlsx',
        ),
        content,
        type,
      })
      toast.success(m.people_doneExport({ count: many }))
      onClose()
    },
    onError: (error) =>
      setProblem(
        error._tag === 'ASSESSMENT_EXPORT_TOO_LARGE'
          ? m.people_exportTooLarge({ count: error.many, most: error.most })
          : formatError(error),
      ),
  })
  const asked = (items.data?.items ?? []).filter(({ status }) => status === 'active').length
  const checks = [
    {
      key: 'about',
      name: m.people_partAbout(),
      about: m.people_exportAbout({ number: numberName }),
      on: true,
      turn: undefined,
    },
    ...(begun
      ? [
          {
            key: 'points',
            name: m.people_exportPoints(),
            about: m.people_groupMany({ count: people.data?.groups.length ?? 0 }),
            on: parts.points,
            turn: () => setParts({ ...parts, points: !parts.points }),
          },
          {
            key: 'items',
            name: m.people_exportItems(),
            about: m.records_onQuestions({ count: asked }),
            on: parts.items,
            turn: () => setParts({ ...parts, items: !parts.items }),
          },
          {
            key: 'claims',
            name: m.people_exportClaims(),
            about: m.people_exportClaimsAbout(),
            on: parts.claims,
            turn: () => setParts({ ...parts, claims: !parts.claims }),
          },
        ]
      : []),
  ]
  return (
    <FormDialog
      open={open}
      title={m.people_exportTitle()}
      {...(asOf === undefined ? {} : { description: asOf })}
      restfulFocus
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={take.isPending || many === 0}
            onClick={() => {
              setProblem(null)
              take.mutate()
            }}
          >
            {take.isPending
              ? m.records_exporting()
              : many === 0
                ? m.records_export()
                : m.people_exportKey({ count: many })}
          </Button>
        </div>
      }
    >
      <Options name={m.records_range()} value={range} options={ranges} onChoose={setRange} />
      {range === 'units' && (
        <div role="group" aria-label={m.people_rangeUnits()} {...stylex.props(styles.tree)}>
          {tree.lines.map((line) => (
            <div key={line.id} {...stylex.props(styles.unit, styles.inset(line.depth))}>
              {line.open === null ? (
                <span {...stylex.props(styles.bare)} />
              ) : (
                <button
                  type="button"
                  aria-label={(line.open ? m.people_fold : m.people_unfold)({ unit: line.name })}
                  aria-expanded={line.open}
                  onClick={line.onTurn}
                  {...stylex.props(styles.fold)}
                >
                  <ChevronRightIcon
                    aria-hidden
                    {...stylex.props(styles.glyph, line.open && styles.turned)}
                  />
                </button>
              )}
              <label {...stylex.props(styles.label)}>
                <Checkbox
                  checked={ticked.stateOf(line.id)}
                  onCheckedChange={() => ticked.turn(line.id)}
                />
                <span {...stylex.props(styles.words)}>{line.name}</span>
                <span {...stylex.props(styles.many)}>{m.queue_many({ count: line.within })}</span>
              </label>
            </div>
          ))}
        </div>
      )}
      <div role="group" aria-label={m.records_content()} {...stylex.props(styles.choice)}>
        <span {...stylex.props(styles.name)}>{m.records_content()}</span>
        <div {...stylex.props(styles.checks)}>
          {checks.map(({ key, name, about, on, turn }) => (
            <label key={key} {...stylex.props(styles.check)}>
              <span {...stylex.props(styles.box)}>
                <Checkbox
                  checked={on}
                  disabled={turn === undefined}
                  onCheckedChange={() => turn?.()}
                />
              </span>
              <span>
                {name}
                <span {...stylex.props(styles.about)}>{about}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <Options
        name={m.people_split()}
        value={split}
        options={
          units.length < 2
            ? []
            : [
                { value: 'one', name: m.people_splitOne() },
                { value: 'above', name: m.people_splitAbove() },
                { value: 'unit', name: m.people_splitUnit() },
                { value: 'files', name: m.people_splitFiles() },
              ]
        }
        onChoose={(next) => setSplit(next as Split)}
      />
      <Options
        name={m.people_order()}
        value={order}
        options={[
          { value: 'unit', name: m.people_orderUnit({ number: numberName }) },
          ...(begun ? [{ value: 'total', name: m.people_orderTotal() }] : []),
        ]}
        onChoose={(next) => setOrder(next as typeof order)}
      />
      <p {...stylex.props(styles.note)}>
        {begun ? m.people_exportNote() : m.people_exportNoteEarly()}
      </p>
      <Feedback message={problem} />
    </FormDialog>
  )
}
