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
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { dayKeyOf } from '@qualy/ui/instant'
import { useClockZone } from '@qualy/web-runtime/when'
import { shownOf } from '@qualy/web-table/column'
import { type Option, Options } from '@qualy/web-table/options'
import { isNarrowed, requestAt } from '@qualy/web-table/place'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import type { Office } from './use-office.ts'
import { useRecordsTable } from './use-records-table.tsx'
import * as m from '#messages'

// Taking a copy of the records away as a workbook: which of them, how much of
// each, and on how many sheets.

const styles = stylex.create({
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  note: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
})

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
/** as many rows as are taken by themselves; more of them are a list */
const PICKED_MOST = 2000

export function OfficeExport({
  open,
  work,
  picked,
  onClose,
}: {
  open: boolean
  work: Office
  /** the rows somebody took; none where they took none */
  picked: readonly string[]
  onClose: () => void
}) {
  const { batch, place, item } = work
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const zone = useClockZone()
  const words = useColumnWords()
  const table = useRecordsTable({ work, words, onOpen: () => {} })
  const narrowed = isNarrowed(place.table) || place.act !== null
  // how many there are where nothing narrows them
  const manyOf = (itemId: string | null) => ({
    ...query.assessment.listOfficeRecords.queryOptions({
      params: { batchId: batch.id },
      query: { page: '1', limit: '1', ...(itemId === null ? {} : { itemId }) },
    }),
    enabled: open,
  })
  const ofAll = useQuery(manyOf(null)).data?.total
  const ofItem = useQuery({ ...manyOf(place.itemId), enabled: open && place.itemId !== null }).data
    ?.total
  // more than a file is asked for by name are all a list finds, which is a range of its own
  const some = picked.length > PICKED_MOST ? [] : picked
  const ranges: readonly Option[] = [
    ...(some.length === 0
      ? []
      : [{ value: 'picked', name: m.office_pickedRecords(), many: some.length }]),
    ...(narrowed && place.tab === 'records'
      ? [{ value: 'list', name: m.office_matchingRecords(), many: work.page?.total ?? 0 }]
      : []),
    ...(item === undefined
      ? []
      : [{ value: 'item', name: m.records_thisQuestion(), many: ofItem }]),
    {
      value: 'all',
      name: (item === undefined ? m.office_all : m.queue_everyItem)(),
      many: ofAll,
    },
  ]
  const [range, setRange] = useState(ranges[0]!.value)
  const [content, setContent] = useState<'shown' | 'all'>('shown')
  const [sheets, setSheets] = useState<'one' | 'each'>('one')
  const [problem, setProblem] = useState<string | null>(null)
  const many = ranges.find((one) => one.value === range)?.many
  // the fields of one question are no other question's
  const over = range === 'all' ? null : (item?.id ?? null)
  const keys = shownOf(table.all, place.table.fields).filter((key) =>
    table.all.some((column) => column.key === key && column.field === true),
  )
  const take = useApiMutation({
    mutationFn: () => {
      const { page: _, limit: __, sort, ...asked } = requestAt(place.table, 1)
      return api.assessment
        .exportOfficeRecords({
          params: { batchId: batch.id },
          payload: {
            ...(over === null ? {} : { itemId: over }),
            ...(range === 'picked' ? { ids: some } : {}),
            ...(range === 'list'
              ? { ...asked, ...(place.act === null ? {} : { act: place.act }) }
              : {}),
            // in the order of the list, where it is that list's
            ...(sort !== undefined && range !== 'all' ? { sort } : {}),
            ...(content === 'all'
              ? {}
              : { columns: over === null || keys.length === 0 ? 'called' : keys.join(',') }),
            sheets,
          },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        )
    },
    onSuccess: (file) => {
      downloadFile({
        filename: fileNameOf(
          [batch.name, over === null ? m.record_tab() : item?.title, dayKeyOf(Date.now(), zone)],
          '.xlsx',
        ),
        content: file,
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
  const byQuestion = over === null && content === 'all'
  return (
    <FormDialog
      open={open}
      waits={many === undefined}
      title={m.office_exportTitle()}
      description={item?.title ?? m.office_all()}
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
      <Options
        name={m.records_content()}
        value={content}
        options={[
          { value: 'shown', name: m.records_shownFields() },
          { value: 'all', name: m.records_everyField() },
        ]}
        onChoose={(next) => setContent(next as typeof content)}
      />
      <Options
        name={m.records_sheets()}
        value={sheets}
        options={[
          { value: 'one', name: (byQuestion ? m.records_sheetEachQuestion : m.records_sheetOne)() },
          { value: 'each', name: m.records_sheetEachUnit() },
        ]}
        onChoose={(next) => setSheets(next as typeof sheets)}
      />
      <p {...stylex.props(styles.note)}>{m.records_exportNote()}</p>
      <Feedback message={problem} />
    </FormDialog>
  )
}
