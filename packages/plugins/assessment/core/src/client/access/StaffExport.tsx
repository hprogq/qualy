import { useState } from 'react'
import { Effect, Stream } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { toast } from '@qualy/ui/toast'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { dayKeyOf } from '@qualy/ui/instant'
import { useClockZone } from '@qualy/web-runtime/when'
import { Options } from '@qualy/web-table/options'
import type { ChosenStaff, People, StaffDeed } from './deeds.ts'
import { isSought, peopleFilterAt } from './reads.ts'
import { unitOpen } from './units.ts'
import type { Staff } from './use-staff.ts'
import * as m from '#messages'

// Taking a copy of the staff away: whose, and what of it. A sheet of the
// temporary appointments is one another round can be given.

const styles = stylex.create({
  footer: { display: 'flex', alignItems: 'center', gap: 8 },
  note: { flexGrow: 1, fontSize: 13, color: tokens.surfaceMutedForeground },
  field: { display: 'flex', flexDirection: 'column', gap: 4 },
  name: { fontWeight: 500 },
  check: {
    display: 'flex',
    minHeight: { default: 38, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 11,
    cursor: 'pointer',
  },
  about: {
    marginInlineStart: 'auto',
    fontSize: 13,
    textAlign: 'end',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function StaffExport({
  open,
  work,
  chosen,
  onClose,
}: {
  open: boolean
  work: Staff
  /** the people somebody took; null where they took none */
  chosen: People | null
  onClose: () => void
  onDeed: (deed: StaffDeed) => void
}) {
  const { batch, place, contents, people, now } = work
  const api = useApi(assessmentApi)
  const zone = useClockZone()
  const unit = unitOpen(work)
  const told = contents.data
  const sought = place.tab === 'people' && isSought(place)
  const ranges: readonly {
    value: string
    name: string
    many: number
    whom: ChosenStaff
    /** nothing but where they stand narrows it, so the numbers beside the parts hold */
    whole: boolean
  }[] = [
    ...(chosen === null
      ? []
      : [
          {
            value: 'picked',
            name: m.access_rangePicked(),
            many: chosen.many,
            whom: chosen.whom,
            whole: false,
          },
        ]),
    ...(sought && people.data !== undefined
      ? [
          {
            value: 'found',
            name: m.people_rangeFound(),
            many: people.data.total,
            whom: {
              every: {
                ...peopleFilterAt(place),
                ...(place.numbers.length === 0 ? {} : { numbers: [...place.numbers] }),
              },
            },
            whole: false,
          },
        ]
      : []),
    ...(unit !== null && place.unitId !== null
      ? [
          {
            value: 'unit',
            name: unit.name,
            many: sought
              ? 0
              : (people.data?.total ??
                told?.units.find(({ id }) => id === place.unitId)?.many ??
                0),
            whom: { every: { unitId: place.unitId } },
            whole: true,
          },
        ]
      : []),
    {
      value: 'all',
      name: m.access_everybody(),
      many: told?.people ?? 0,
      whom: { every: {} },
      whole: unit === null,
    },
  ]
  const [range, setRange] = useState(ranges[0]!.value)
  const [parts, setParts] = useState({ people: true, temporary: true, duties: true, acts: false })
  const [problem, setProblem] = useState<string | null>(null)
  const at = ranges.find(({ value }) => value === range) ?? ranges.at(-1)!
  const take = useApiMutation({
    mutationFn: () =>
      api.assessment
        .exportAccess({ params: { batchId: batch.id }, payload: { whom: at.whom, ...parts } })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        ),
    onSuccess: (content) => {
      downloadFile({
        filename: fileNameOf([batch.name, m.access_tab(), dayKeyOf(now, zone)], '.xlsx'),
        content,
        type: SHEET,
      })
      toast.success(m.access_doneExport())
      onClose()
    },
    onError: (error) =>
      setProblem(
        error._tag === 'ASSESSMENT_EXPORT_TOO_LARGE'
          ? m.people_exportTooLarge({ count: error.many, most: error.most })
          : formatError(error),
      ),
  })
  const checks = [
    { key: 'people' as const, name: m.access_sheetPeople(), about: m.access_partPeople() },
    {
      key: 'temporary' as const,
      name: m.access_tabTemporary(),
      about: at.whole
        ? m.access_partTemporary({ count: told?.temporary ?? 0 })
        : m.access_partTemporaryAny(),
    },
    {
      key: 'duties' as const,
      name: m.access_tabDuties(),
      about: at.whole ? m.access_items({ count: told?.duties ?? 0 }) : '',
    },
    {
      key: 'acts' as const,
      name: m.access_tabActs(),
      about: at.value === 'all' ? m.records_many({ count: told?.acts ?? 0 }) : '',
    },
  ]
  return (
    <FormDialog
      open={open}
      title={m.access_exportTitle()}
      restfulFocus
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <span {...stylex.props(styles.note)}>{m.access_exportNoted()}</span>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={take.isPending || !Object.values(parts).some(Boolean)}
            onClick={() => {
              setProblem(null)
              take.mutate()
            }}
          >
            {take.isPending ? m.records_exporting() : m.access_exportKey()}
          </Button>
        </div>
      }
    >
      {ranges.length > 1 && (
        <Options
          name={m.records_range()}
          value={range}
          options={ranges.map(({ value, name, many }) => ({
            value,
            name,
            ...(many === 0 ? {} : { many }),
          }))}
          onChoose={setRange}
        />
      )}
      <div role="group" aria-label={m.access_exportWhat()} {...stylex.props(styles.field)}>
        <span {...stylex.props(styles.name)}>{m.access_exportWhat()}</span>
        {checks.map(({ key, name, about }) => (
          <label key={key} data-part={key} {...stylex.props(styles.check)}>
            <Checkbox
              checked={parts[key]}
              onCheckedChange={(on) => setParts({ ...parts, [key]: on === true })}
            />
            {name}
            <span {...stylex.props(styles.about)}>{about}</span>
          </label>
        ))}
      </div>
      <Feedback message={problem} />
    </FormDialog>
  )
}
