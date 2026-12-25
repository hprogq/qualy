import type { SupportedLocale } from '@qualy/i18n-contract'
import type { CellKind, CellValue } from '@qualy/spreadsheet'
import { type MessageRef, render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { type AtomicSchema, choiceLabel, displayTitle, kindOf } from '@qualy/value-schema'
import type * as M from '#messages'
import type { FieldColumn } from '../claims-table/columns.ts'
import type { StepName } from '../entry/course.ts'
import { column, type ExportColumn, momentsIn } from '../files/sheets.ts'
import type { LinePart } from '../entry/identity.ts'
import type { ActLine } from './acts.ts'
import type { ActChange } from './changes-db.ts'
import type { ClaimLine } from './lines.ts'
import type { RecordLine } from '../office/lines.ts'
import type { ClaimStanding } from './states.ts'
import type { Verdict } from './verdicts.ts'

// The columns of an exported table, in the words the page itself uses.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const MINUTE = 60_000

const CELL_OF: Partial<Readonly<Record<FieldColumn['kind'], CellKind>>> = {
  number: 'number',
  files: 'number',
  date: 'date',
}

export const exportWords = (input: {
  readonly locale: SupportedLocale
  /** the clock the round is run by */
  readonly timezone: string
  /** what the institution calls a person's number */
  readonly businessNo: string
}) => {
  const { locale, timezone, businessNo } = input
  const say = (ref: MessageRef) => render(text(ref), { locale })
  const chinese = locale === 'zh-CN'
  const several = chinese ? '、' : ', '
  const beside = chinese ? '，' : ', '
  const colon = say(m.queue_colon)
  const moment = momentsIn(timezone)
  const part = ({ label, value }: LinePart) => (label === null ? value : `${label} ${value}`)
  const step = (one: StepName | null): string | null =>
    one === null
      ? null
      : (one.label ?? [one.nodeName, one.roleNames.join(several)].filter(Boolean).join(' / '))
  /** what a field says, as the form's own words say it */
  const answer = (field: FieldColumn, said: string | undefined): CellValue => {
    if (said === undefined) return null
    if (field.kind === 'choice')
      return field.options.find(({ value }) => value === said)?.label ?? said
    return field.kind === 'yes-no'
      ? say(said === 'true' ? m.recognition_yes : m.recognition_no)
      : said
  }
  /** a determination in the words its own schema gives it */
  const determined = (schema: AtomicSchema, value: unknown): string =>
    value === null || value === undefined || value === ''
      ? say(m.claims_blank)
      : typeof value === 'boolean'
        ? say(value ? m.recognition_yes : m.recognition_no)
        : kindOf(schema) === 'choice'
          ? choiceLabel(schema as never, String(value), locale)
          : String(value)
  const change = (one: ActChange | null): string | null =>
    one === null
      ? null
      : [
          ...(one.turned === null
            ? []
            : [say(one.turned === 'passed' ? m.records_turnedPassed : m.records_turnedRefused)]),
          ...one.fields.map(({ id, schema }) => {
            const field = schema as AtomicSchema
            return render(
              text(m.records_moved, {
                field: displayTitle(field, id, locale),
                was: determined(field, one.was[id]),
                now: determined(field, one.is[id]),
              }),
              { locale },
            )
          }),
        ].join(chinese ? '；' : '; ')

  const state = (line: ClaimLine): string => {
    switch (line.state) {
      case 'stuck':
        return say(m.records_stateStuck)
      case 'owner':
        return say(line.wants === 'supplement' ? m.claims_stateAsked : m.claims_stateReturned)
      case 'review':
        return say(m.claims_stateReview)
      case 'refused':
        return say(m.claims_stateRefused)
      case 'settled':
        return say(line.recorded ? m.claims_stateRecorded : m.claims_statePassed)
      default:
        return say(m.items_statusVoided)
    }
  }
  const OFFICE_STATE: Readonly<Record<ClaimStanding, MessageRef>> = {
    stuck: m.records_stateStuck,
    owner: m.office_stateAsked,
    review: m.office_stateContested,
    refused: m.office_stateOverturned,
    settled: m.claims_stateRecorded,
    off: m.items_statusVoided,
    gone: m.office_stateRevoked,
  }
  const VERDICT: Readonly<Record<Verdict, MessageRef>> = {
    back: m.records_verdictBack,
    ask: m.queue_actAsk,
    raise: m.queue_actRaise,
    refuse: m.queue_actRefuse,
    pass: m.queue_actPass,
    anew: m.records_verdictAnew,
  }

  const person = <
    Row extends Pick<ClaimLine, 'participantName' | 'businessNo' | 'unitName'>,
  >(): readonly ExportColumn<Row>[] => [
    column<Row>(say(m.records_name), 'text', 12, (row) => row.participantName),
    column<Row>(businessNo, 'text', 16, (row) => row.businessNo),
    column<Row>(say(m.records_unit), 'text', 22, (row) => row.unitName),
  ]
  const question = <Row extends { readonly itemTitle: string }>() =>
    column<Row>(say(m.records_question), 'text', 22, (row) => row.itemTitle)
  const called = <Row extends { readonly name: readonly LinePart[] }>() =>
    column<Row>(say(m.records_claim), 'text', 32, (row) => row.name.map(part).join(beside))

  /** a field: what a claim stands at there, and beside it what was filed where that was asked for as well */
  const field = (one: FieldColumn, both: boolean): readonly ExportColumn<ClaimLine>[] => {
    const kind = CELL_OF[one.kind] ?? 'text'
    const figure = kind === 'number' && !one.whole && one.kind === 'number' ? 'amount' : kind
    const now = column<ClaimLine>(one.name, figure, 14, (row) => answer(one, row.cells[one.key]))
    return both && one.judged.length > 0 && !one.staff
      ? [
          now,
          column<ClaimLine>(
            render(text(m.records_filedAs, { field: one.name }), { locale }),
            figure,
            14,
            (row) => answer(one, row.was[one.key] ?? row.cells[one.key]),
          ),
        ]
      : [now]
  }
  /** what the reviewers determined otherwise than it was filed, field by field */
  const changes = (fields: readonly FieldColumn[]) =>
    column<ClaimLine>(say(m.records_changes), 'text', 28, (row) =>
      fields
        .filter(({ key }) => row.was[key] !== undefined)
        .map((one) => {
          const [was, now] = [row.was[one.key], row.cells[one.key]].map((said) =>
            String(answer(one, said) ?? say(m.claims_blank)),
          )
          return render(text(m.records_moved, { field: one.name, was: was!, now: now! }), {
            locale,
          })
        })
        .join(chinese ? '；' : '; '),
    )
  const result: readonly ExportColumn<ClaimLine>[] = [
    column(say(m.records_filed), 'moment', 18, (row) => moment(row.filedAt)),
    column(say(m.records_score), 'amount', 10, (row) => row.worth),
    column(say(m.records_state), 'text', 14, state),
    column(say(m.records_step), 'text', 18, (row) => step(row.step)),
    column(say(m.records_decided), 'moment', 18, (row) => moment(row.decidedAt)),
    column(say(m.records_why), 'text', 32, (row) => row.reason),
  ]
  /** how a record of the office stands: why it was made, by whom, and what it comes to */
  const records: readonly ExportColumn<RecordLine>[] = [
    column(say(m.office_basis), 'text', 32, (row) => row.basis),
    column(say(m.office_recordedAt), 'moment', 18, (row) => moment(row.recordedAt)),
    column(say(m.office_recordedBy), 'text', 12, (row) => row.recordedBy),
    column(say(m.office_source), 'text', 10, (row) =>
      say(row.act?.by === 'import' ? m.office_sourceImport : m.office_sourceRecord),
    ),
    column(say(m.records_score), 'amount', 10, (row) => row.worth),
    column(say(m.office_state), 'text', 14, (row) => say(OFFICE_STATE[row.state])),
  ]
  const acts: readonly ExportColumn<ActLine>[] = [
    column(say(m.records_reviewer), 'text', 12, (row) => row.by?.name ?? null),
    column(say(m.records_at), 'text', 18, (row) => step(row.step)),
    column(say(m.records_done), 'moment', 18, (row) => moment(row.at)),
    column(say(m.records_verdict), 'text', 14, (row) => say(VERDICT[row.verdict])),
    column(say(m.records_opinion), 'text', 40, (row) =>
      [row.reason, row.comment].filter((one) => one !== null && one.trim() !== '').join(colon),
    ),
    column(say(m.records_changes), 'text', 28, (row) => change(row.change)),
    column(say(m.records_tookHours), 'number', 12, (row) =>
      row.took === null ? null : Math.round(row.took / (6 * MINUTE)) / 10,
    ),
  ]
  return {
    say: {
      claims: say(m.records_tab),
      acts: say(m.records_acts),
      records: say(m.record_tab),
      course: say(m.records_course),
      noUnit: say(m.records_noUnit),
    },
    /** the answers of a claim one after another, for a sheet that holds claims on several questions */
    everything: (answers: readonly { readonly name: string; readonly value: string }[]) =>
      answers.map(({ name, value }) => `${name}${colon}${value}`).join(chinese ? '；' : '; '),
    claims: {
      person: person<ClaimLine>(),
      question: question<ClaimLine>(),
      called: called<ClaimLine>(),
      field,
      changes,
      result,
    },
    records,
    acts: {
      person: person<ActLine>(),
      question: question<ActLine>(),
      called: called<ActLine>(),
      done: acts,
    },
  }
}

export type ExportWords = ReturnType<typeof exportWords>
