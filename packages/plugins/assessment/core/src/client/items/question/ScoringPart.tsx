import * as stylex from '@stylexjs/stylex'
import {
  type AtomicSchema,
  choiceLabel,
  type ChoiceSchema,
  inputOrder,
  kindOf,
} from '@qualy/value-schema'
import { Few } from '@qualy/ui/few'
import { Bone } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot } from '@qualy/web-runtime'
import type { ScoreTable } from '../../../scoring/score-table.ts'
import { calculatorSummarySlot } from '../../../surfaces.ts'
import { trimAmount } from '../../entry/model.ts'
import { parameterDescription, parameterSchemaOf, parameterTitle } from '../editor/draft/schema.ts'
import { type Contract, type Draft, own } from '../editor/draft/shape.ts'
import type { Previewed } from '../preview/previewed.ts'
import { tableIn } from '../table/scoring.ts'
import { Part, Quiet } from './Part.tsx'
import * as m from '#messages'

// How a record of a question turns into points: one amount, a table of them,
// or a rule another plugin keeps, with whatever is fixed about it.

const styles = stylex.create({
  each: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 5, margin: 0 },
  figure: {
    fontSize: 30,
    lineHeight: '38px',
    fontWeight: 600,
    letterSpacing: '-0.02em',
    fontVariantNumeric: 'tabular-nums',
  },
  unit: { fontSize: 15 },
  per: { marginInlineStart: 9, fontSize: 13.5, color: tokens.surfaceMutedForeground },
  due: { color: tokens.warningForeground },
  // ---- what is fixed ----
  values: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(auto-fill, minmax(118px, 1fr))',
      [breakpoints.phone]: 'repeat(auto-fill, minmax(104px, 1fr))',
    },
    gap: 20,
    margin: 0,
    marginBlock: '22px 4px',
  },
  value: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column-reverse',
    justifyContent: 'flex-end',
  },
  what: {
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  says: {
    margin: 0,
    fontSize: 20,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.012em',
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
  },
  // words are not figures, and a long one is read rather than looked at
  worded: { fontSize: 15, lineHeight: '24px', letterSpacing: 0 },
  // ---- a table of amounts ----
  by: { margin: 0, marginBlockEnd: 12, color: tokens.surfaceMutedForeground },
  room: { overflowX: 'auto', scrollbarWidth: 'thin' },
  table: { borderCollapse: 'separate', borderSpacing: 0 },
  cell: {
    minWidth: 92,
    height: 38,
    paddingInline: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontWeight: 600,
    textAlign: 'end',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  head: {
    height: 34,
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  // the options stay in sight while the amounts go by under them
  row: {
    position: 'sticky',
    insetInlineStart: 0,
    zIndex: 1,
    minWidth: 120,
    maxWidth: 220,
    overflow: 'hidden',
    paddingInlineStart: 0,
    fontWeight: 400,
    textAlign: 'start',
    textOverflow: 'ellipsis',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: tokens.background },
  },
})

const fold = (all: (count: number) => string) => ({ all, less: commonMessages.action_fold() })

export function ScoringPart({
  reading: { batchId, item, draft, contract, contractState },
  onEdit,
  onLater,
}: {
  reading: Previewed
  onEdit?: (() => void) | undefined
  /** leads to where another version of the rule is chosen */
  onLater?: (() => void) | undefined
}) {
  const { scoring } = draft
  const table = tableIn(scoring)
  return (
    <Part name={m.items_scoringMethod()} onEdit={onEdit} data-testid="question-scoring">
      {scoring.method === 'fixed' ? (
        <Fixed draft={draft} />
      ) : table !== null ? (
        <Amounts table={table} />
      ) : scoring.method === 'unsupported' ? (
        <Quiet>{m.items_structureEachByRule()}</Quiet>
      ) : (
        <>
          <UiSlot
            token={calculatorSummarySlot}
            context={{
              batchId,
              itemId: item?.id ?? null,
              calculator: scoring.calculator,
              as: 'whole',
              onLater,
            }}
            fallback={<Quiet>{m.items_structureEachByRule()}</Quiet>}
          />
          {contractState.kind === 'pending' ? (
            <div aria-hidden {...stylex.props(styles.values)}>
              {[0, 1, 2].map((at) => (
                <Bone key={at} w={72} h={22} />
              ))}
            </div>
          ) : (
            <FixedValues draft={draft} contract={contract} />
          )}
        </>
      )}
    </Part>
  )
}

function Fixed({ draft }: { draft: Draft }) {
  const amount = draft.fixedValue.trim()
  return (
    <p {...stylex.props(styles.each)}>
      <span {...stylex.props(styles.figure, amount === '' && styles.due)}>
        {amount === '' ? m.question_unset() : trimAmount(amount)}
      </span>
      {amount !== '' && <span {...stylex.props(styles.unit)}>{m.items_fixedValueUnit()}</span>}
      <span {...stylex.props(styles.per)}>
        {(draft.mode === 'automatic' ? m.question_eachPerson : m.question_eachClaim)()}
      </span>
    </p>
  )
}

/** a value as it is read; what is said as a word and what as a figure look apart */
const saidOf = (
  schema: AtomicSchema,
  value: unknown,
  locale: string,
): { readonly says: string; readonly worded: boolean } => {
  switch (kindOf(schema)) {
    case 'boolean':
      return {
        says: value === true || value === 'true' ? m.recognition_yes() : m.recognition_no(),
        worded: true,
      }
    case 'choice':
      return { says: choiceLabel(schema as ChoiceSchema, String(value), locale), worded: true }
    case 'text':
      return { says: String(value), worded: true }
    case 'date':
      return { says: String(value), worded: false }
    default:
      return { says: trimAmount(String(value)), worded: false }
  }
}

/** what the rule is given that is the same for every record */
function FixedValues({ draft, contract }: { draft: Draft; contract: Contract | null }) {
  const locale = useLocale()
  if (draft.scoring.method !== 'calculated' || contract === null) return null
  const { bindings } = draft.scoring
  const fixed = inputOrder(contract.inputSchema).flatMap((parameter) => {
    const binding = own(bindings, parameter)
    const schema = parameterSchemaOf(contract, parameter)
    return binding?.kind === 'constant' && schema !== undefined
      ? [{ parameter, schema, value: binding.draft ?? binding.value }]
      : []
  })
  if (fixed.length === 0) return null
  return (
    <Few list={fixed} most={12} slack={3} words={fold((count) => m.question_allValues({ count }))}>
      {(shown) => (
        <dl data-testid="question-fixed" {...stylex.props(styles.values)}>
          {shown.map(({ parameter, schema, value }) => {
            const missing = value === undefined || value === ''
            const { says, worded } = missing
              ? { says: m.question_unset(), worded: true }
              : saidOf(schema, value, locale)
            return (
              <div key={parameter} {...stylex.props(styles.value)}>
                <dt
                  title={parameterDescription(contract, parameter, locale)}
                  {...stylex.props(styles.what)}
                >
                  {parameterTitle(contract, parameter, locale)}
                </dt>
                <dd {...stylex.props(styles.says, worded && styles.worded, missing && styles.due)}>
                  {says}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
    </Few>
  )
}

/** an amount for every option of a condition, or for every pair of two */
function Amounts({ table: { axes, amounts } }: { table: ScoreTable }) {
  const [down, across] = axes
  if (down === undefined) return <Quiet>{m.question_unset()}</Quiet>
  const named = (title: string) => (title.trim() === '' ? m.items_conditionUnnamed() : title)
  const columns = across?.options.map(({ value, label }) => ({ key: value, name: label })) ?? [
    { key: '', name: m.items_tableAmount() },
  ]
  return (
    <>
      <p {...stylex.props(styles.by)}>
        {across === undefined
          ? m.question_tableBy({ first: named(down.title) })
          : m.question_tableByBoth({ first: named(down.title), second: named(across.title) })}
      </p>
      <Few
        list={down.options.map((option, at) => ({ ...option, own: amounts[at] ?? [] }))}
        most={7}
        words={fold((count) => m.question_allRows({ count }))}
      >
        {(shown) => (
          <div tabIndex={0} {...stylex.props(styles.room)}>
            <table data-testid="question-amounts" {...stylex.props(styles.table)}>
              <thead>
                <tr>
                  <th scope="col" {...stylex.props(styles.cell, styles.head, styles.row)}>
                    {named(down.title)}
                  </th>
                  {columns.map(({ key, name }) => (
                    <th key={key} scope="col" {...stylex.props(styles.cell, styles.head)}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map(({ value, label, own: row }) => (
                  <tr key={value}>
                    <th scope="row" title={label} {...stylex.props(styles.cell, styles.row)}>
                      {label}
                    </th>
                    {columns.map(({ key }, at) => {
                      const amount = row[at]?.trim() ?? ''
                      return (
                        <td key={key} {...stylex.props(styles.cell, amount === '' && styles.due)}>
                          {amount === '' ? m.question_unset() : trimAmount(amount)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Few>
    </>
  )
}
