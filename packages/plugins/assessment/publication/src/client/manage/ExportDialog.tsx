import { useId, useState } from 'react'
import { Effect, Stream } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { type Option, Options } from '@qualy/plugin-assessment/client/round'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { toast } from '@qualy/ui/toast'
import {
  publicationApi,
  type PublicationDetail,
  type PublicationResults,
  type PublicationUnit,
} from '../api.ts'
import { sayFailure } from '../refusals.ts'
import { lines } from './settings/lines.ts'
import * as m from '#messages'

// The results as a workbook: whose, how much of each, and on how many
// sheets. What it comes to is said before it is made.

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 18 },
  fields: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
  foot: { display: 'flex', width: '100%', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  said: { minWidth: 0, flexGrow: 1, flexBasis: 160 },
})

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const ONE = 'one'

const FIELDS = ['ranks', 'numbers', 'units', 'groups', 'items', 'claims', 'seen'] as const
type Fields = Readonly<Record<(typeof FIELDS)[number], boolean>>

export function ExportDialog({
  open,
  publication,
  units,
  unit,
  unseen,
  onClose,
}: {
  open: boolean
  publication: PublicationDetail
  units: readonly PublicationUnit[]
  /** the unit the results were being read of; null for everybody */
  unit:
    | (NonNullable<PublicationResults['unit']> & {
        readonly people: number
        readonly seen: number | null
      })
    | null
  /** only those who had not looked were being read */
  unseen: boolean
  onClose: () => void
}) {
  const id = useId()
  const api = useApi(publicationApi)
  const number = useTerm(authTerms.businessNumber)
  const { levels, seen, people, name } = publication
  const watched = seen !== null
  const [whom, setWhom] = useState<'all' | 'unit' | 'unseen'>(
    unseen && watched ? 'unseen' : unit === null ? 'all' : 'unit',
  )
  const [fields, setFields] = useState<Fields>({
    ranks: true,
    numbers: true,
    units: true,
    groups: true,
    items: false,
    claims: false,
    seen: watched,
  })
  const [split, setSplit] = useState(ONE)
  const missing = watched ? (unit === null ? people - seen : unit.people - (unit.seen ?? 0)) : 0
  const ranges = [
    { value: 'all', name: m.level_all(), many: people },
    ...(unit === null ? [] : [{ value: 'unit', name: unit.name, many: unit.people }]),
    ...(watched
      ? [
          {
            value: 'unseen',
            name: unit === null ? m.export_unseen() : m.export_unseenOf({ unit: unit.name }),
            many: missing,
          },
        ]
      : []),
  ]
  // how many units of a kind there are in what is taken: each is a sheet
  const inside = (level: string) => {
    const scoped = whom === 'all' || unit === null ? null : unit.id
    if (scoped === null) return levels.find(({ id: one }) => one === level)?.units ?? 0
    const parents = new Map(units.map((one) => [one.id, one.parentId]))
    const under = (start: string) => {
      for (let one: string | null = start; one !== null; one = parents.get(one) ?? null)
        if (one === scoped) return true
      return false
    }
    return units.filter((one) => one.level === level && under(one.id)).length
  }
  const splits: readonly Option[] = [
    { value: ONE, name: m.export_together() },
    ...levels.flatMap(({ id: level, name: kind }) => {
      const sheets = inside(level)
      return kind === null || sheets < 2
        ? []
        : [{ value: level, name: m.export_by({ kind }), many: sheets }]
    }),
  ]
  const chosen = splits.some(({ value }) => value === split) ? split : ONE
  const sheets = splits.find(({ value }) => value === chosen)?.many ?? 1
  const many = ranges.find(({ value }) => value === whom)?.many ?? 0
  const write = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication
        .exportPublication({
          params: { publicationId: publication.id },
          payload: {
            unitId: whom === 'all' ? null : (unit?.id ?? null),
            unseen: whom === 'unseen',
            ...fields,
            seen: watched && fields.seen,
            split: chosen === ONE ? null : chosen,
          },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        ),
    onSuccess: (content) => {
      downloadFile({ filename: fileNameOf([name], '.xlsx'), content, type: SHEET })
      toast.success(m.export_done({ count: many }))
      onClose()
    },
    onError: (error) =>
      toast.error(
        error._tag === 'ASSESSMENT_EXPORT_TOO_LARGE'
          ? m.export_tooLarge({ count: error.many, most: error.most })
          : sayFailure(error),
      ),
  })
  const field = (key: (typeof FIELDS)[number], says: string) => (
    <label key={key} {...stylex.props(lines.line)}>
      <Checkbox
        checked={fields[key]}
        onCheckedChange={() => setFields({ ...fields, [key]: !fields[key] })}
      />
      <span {...stylex.props(lines.words)}>{says}</span>
    </label>
  )
  return (
    <FormDialog
      open={open}
      title={m.export_title()}
      restfulFocus
      onClose={write.isPending ? () => {} : onClose}
      footer={
        <div {...stylex.props(styles.foot)}>
          <span {...stylex.props(lines.label, styles.said)}>
            {m.export_sheets({ count: sheets })}
          </span>
          <Button variant="outline" disabled={write.isPending} onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            data-testid="publication-export"
            disabled={write.isPending || many === 0}
            onClick={() => write.mutate()}
          >
            {write.isPending ? m.export_working() : m.export_go()}
          </Button>
        </div>
      }
    >
      <div {...stylex.props(styles.form)}>
        <div>
          <span id={`${id}-whom`} {...stylex.props(lines.label)}>
            {m.export_whom()}
          </span>
          <RadioGroup
            aria-labelledby={`${id}-whom`}
            name={`${id}-whom`}
            value={whom}
            onValueChange={(next) => setWhom(next as typeof whom)}
            xstyle={lines.list}
          >
            {ranges.map((range) => (
              <label key={range.value} {...stylex.props(lines.line)}>
                <RadioGroupItem value={range.value} />
                <span {...stylex.props(lines.words)}>{range.name}</span>
                <span {...stylex.props(lines.about)}>{m.units_people({ count: range.many })}</span>
              </label>
            ))}
          </RadioGroup>
        </div>
        <div>
          <span {...stylex.props(lines.label)}>{m.export_what()}</span>
          <div
            role="group"
            aria-label={m.export_what()}
            {...stylex.props(lines.list, styles.fields)}
          >
            {field('ranks', m.level_title())}
            {field('numbers', number)}
            {field('units', m.people_unit())}
            {field('groups', m.list_groups())}
            {field('items', m.list_items())}
            {field('claims', m.export_claims())}
            {watched && field('seen', m.fact_seen())}
          </div>
        </div>
        <Options name={m.export_split()} value={chosen} options={splits} onChoose={setSplit} />
      </div>
    </FormDialog>
  )
}
