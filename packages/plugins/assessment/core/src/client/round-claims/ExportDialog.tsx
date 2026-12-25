import { useState } from 'react'
import { Effect, Stream } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { toast } from '@qualy/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { dayBegan, dayKeyOf } from '../batch/calendar.ts'
import { useBatchZone } from '../batch/zone.ts'
import { isNarrowed, requestAt } from '../table/place.ts'
import { SPAN_BACK } from './reads.ts'
import { useFieldKeys } from './use-field-keys.ts'
import type { RoundClaims } from './use-round-claims.ts'
import * as m from '#messages'

// Taking a copy of a list away as a workbook: which rows of it, how much of
// each, and on how many sheets. What was chosen is what the file holds, with
// how much that is said beside each choice.

const styles = stylex.create({
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  choice: { display: 'flex', flexDirection: 'column', gap: 7 },
  name: { fontWeight: 500 },
  many: {
    marginInlineStart: 6,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  note: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
})

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
/** as many rows as are taken by themselves; more of them are a list */
const PICKED_MOST = 2000

interface Option {
  readonly value: string
  readonly name: string
  readonly many?: number | undefined
}

function Options({
  name,
  value,
  options,
  onChoose,
}: {
  name: string
  value: string
  options: readonly Option[]
  onChoose: (value: string) => void
}) {
  const phone = useIsMobile()
  // one way of doing it is no choice
  if (options.length < 2) return null
  return (
    <div {...stylex.props(styles.choice)}>
      <span {...stylex.props(styles.name)}>{name}</span>
      <ToggleGroup
        aria-label={name}
        fill
        size={phone ? 'touch' : 'sm'}
        orientation={phone && options.length > 2 ? 'vertical' : 'horizontal'}
        value={value}
        onValueChange={onChoose}
      >
        {options.map((option) => (
          <ToggleGroupItem key={option.value} value={option.value}>
            {option.name}
            {option.many !== undefined && (
              <span {...stylex.props(styles.many)}>{m.queue_many({ count: option.many })}</span>
            )}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

export function ExportDialog({
  open,
  work,
  picked,
  onClose,
}: {
  open: boolean
  work: RoundClaims
  /** the rows somebody took; none where they took none */
  picked: readonly string[]
  onClose: () => void
}) {
  const { batch, place, item, now } = work
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const zone = useBatchZone()
  const ofActs = place.view === 'acts'
  const whole = useQuery({
    ...query.assessment.getClaimContents.queryOptions({
      params: { batchId: batch.id },
      query: {},
    }),
    enabled: open,
  }).data
  const listed = (ofActs ? work.acts.data?.total : work.page?.total) ?? 0
  const narrowed =
    isNarrowed(place.table) || place.people.length > 0 || (ofActs && place.span !== null)
  const inUse = new Set(work.items.filter((one) => one.status === 'active').map((one) => one.id))
  const all = whole?.items
    .filter((one) => inUse.has(one.itemId))
    .reduce((sum, one) => sum + one.all, 0)
  const onItem = whole?.items.find((one) => one.itemId === place.itemId)?.all ?? 0
  const some = picked.slice(0, PICKED_MOST)
  const ranges: readonly Option[] = [
    ...(some.length === 0
      ? []
      : [
          {
            value: 'picked',
            name: (ofActs ? m.records_pickedActs : m.records_pickedClaims)(),
            many: some.length,
          },
        ]),
    ...(narrowed
      ? [
          {
            value: 'list',
            name: (ofActs ? m.records_matchingActs : m.records_matchingClaims)(),
            many: listed,
          },
        ]
      : []),
    ...(ofActs
      ? [{ value: 'all', name: m.records_everyAct(), many: whole?.acts }]
      : [
          ...(item === undefined
            ? []
            : [{ value: 'item', name: m.records_thisQuestion(), many: onItem }]),
          {
            value: 'all',
            name: (item === undefined ? m.records_all : m.queue_everyItem)(),
            many: all,
          },
        ]),
  ]
  const [range, setRange] = useState(ranges[0]!.value)
  const [content, setContent] = useState<'shown' | 'all' | 'course'>('shown')
  const [sheets, setSheets] = useState<'one' | 'each'>('one')
  const [problem, setProblem] = useState<string | null>(null)
  const keys = useFieldKeys(work)
  const many = ranges.find((one) => one.value === range)?.many
  // the fields of one question are no other question's
  const over = range === 'all' ? null : (item?.id ?? null)
  const take = useApiMutation({
    mutationFn: () => {
      const { page: _, limit: __, sort, ...asked } = requestAt(place.table, 1)
      const since = place.span === null ? null : dayBegan(now, zone, SPAN_BACK[place.span])
      return api.assessment
        .exportClaims({
          params: { batchId: batch.id },
          payload: {
            of: ofActs ? 'acts' : 'claims',
            ...(over === null || ofActs ? {} : { itemId: over }),
            ...(range === 'picked' ? { ids: some } : {}),
            ...(range === 'list'
              ? {
                  ...asked,
                  ...(place.people.length === 0 ? {} : { people: place.people }),
                  ...(ofActs && since !== null ? { since: new Date(since).toISOString() } : {}),
                }
              : {}),
            // in the order of the list, where it is that list's
            ...(sort !== undefined && range !== 'all' ? { sort } : {}),
            ...(ofActs || content !== 'shown'
              ? {}
              : { columns: over === null || keys.length === 0 ? 'called' : keys.join(',') }),
            course: !ofActs && content === 'course',
            sheets,
          },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        )
    },
    onSuccess: (content) => {
      downloadFile({
        filename: fileNameOf(
          [
            batch.name,
            ofActs ? m.records_acts() : over === null ? m.records_tab() : item?.title,
            dayKeyOf(now, zone),
          ],
          '.xlsx',
        ),
        content,
        type: SHEET,
      })
      toast.success(m.records_exported())
      onClose()
    },
    onError: (error) =>
      setProblem(
        error._tag === 'ASSESSMENT_EXPORT_TOO_LARGE'
          ? m.records_exportTooLarge({ count: error.many, most: error.most })
          : formatError(error),
      ),
  })
  // with every field each question has a sheet of its own: no two have the same ones
  const byQuestion = !ofActs && over === null && content !== 'shown'
  return (
    <FormDialog
      open={open}
      title={(ofActs ? m.records_exportActs : m.records_exportClaims)()}
      description={ofActs ? m.records_acts() : (item?.title ?? m.records_all())}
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
            {take.isPending ? m.records_exporting() : m.records_exportKey()}
          </Button>
        </div>
      }
    >
      <Options name={m.records_range()} value={range} options={ranges} onChoose={setRange} />
      {!ofActs && (
        <Options
          name={m.records_content()}
          value={content}
          options={[
            { value: 'shown', name: m.records_shownFields() },
            { value: 'all', name: m.records_everyField() },
            { value: 'course', name: m.records_everyFieldAndCourse() },
          ]}
          onChoose={(next) => setContent(next as typeof content)}
        />
      )}
      <Options
        name={m.records_sheets()}
        value={sheets}
        options={[
          { value: 'one', name: (byQuestion ? m.records_sheetEachQuestion : m.records_sheetOne)() },
          {
            value: 'each',
            name: (ofActs ? m.records_sheetEachReviewer : m.records_sheetEachUnit)(),
          },
        ]}
        onChoose={(next) => setSheets(next as typeof sheets)}
      />
      <p {...stylex.props(styles.note)}>{m.records_exportNote()}</p>
      <Feedback message={problem} />
    </FormDialog>
  )
}
