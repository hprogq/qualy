import { Effect, Schema } from 'effect'
import { canonicalDecimal, normalizeAtomicSchema, normalizeInputSchema } from '@qualy/value-schema'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import {
  CalculatorContractError,
  CalculatorEvaluationError,
  CalculatorRuntimeError,
  type CalculatorRegistration,
  type FrozenCalculatorContract,
} from '../plugin.ts'
import { contractHashOf } from './contract.ts'
import { LOOKUP_REF, tableInputSchema, tableIssues, type ScoreTable } from './score-table.ts'

// `lookup@1`: the amount a table gives for the options a record was
// determined to be.
//
// A revision stores the table as it was filled in, words and all. What a plan
// freezes is only what the arithmetic reads: which determinations pick the
// amount, and the amounts by the values that pick them. So renaming a
// condition or moving a row is not a change of arithmetic to anybody
// comparing plans, and an amount is.

/** the table as an administrator leaves it: every name given, every cell filled */
const configSchema = Schema.Struct({
  axes: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      title: Schema.String,
      options: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
    }),
  ),
  amounts: Schema.Array(Schema.Array(Schema.String)),
}).check(
  Schema.makeFilter((table: ScoreTable) => {
    const wrong = tableIssues(table)[0]
    return wrong === undefined ? undefined : `the table is not finished: ${wrong.code}`
  }),
)

type Amounts = Readonly<Record<string, string | Readonly<Record<string, string>>>>

/** the table as it is executed */
interface FrozenTable {
  /** the parameters that pick an amount, the rows' first */
  readonly by: readonly string[]
  readonly amounts: Amounts
}

const frozenShape = Schema.Struct({
  by: Schema.Array(Schema.String),
  amounts: Schema.Record(
    Schema.String,
    Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
  ),
})

const executed = ({ axes, amounts }: ScoreTable): FrozenTable => {
  const [rows, columns] = axes
  const amount = (row: number, column: number) => canonicalDecimal(amounts[row]![column]!.trim())!
  return {
    by: axes.map((axis) => axis.key),
    amounts: Object.fromEntries(
      rows!.options.map((option, row) => [
        option.value,
        columns === undefined
          ? amount(row, 0)
          : Object.fromEntries(
              columns.options.map((one, column) => [one.value, amount(row, column)]),
            ),
      ]),
    ),
  }
}

/** the amount one set of determinations picks, or nothing where the table has no such cell */
const picked = (
  { by, amounts }: FrozenTable,
  input: Readonly<Record<string, unknown>>,
): string | undefined => {
  let at: string | Amounts | undefined = amounts
  for (const parameter of by) {
    const value = input[parameter]
    if (typeof value !== 'string' || typeof at !== 'object' || !Object.hasOwn(at, value)) {
      return undefined
    }
    at = at[value]
  }
  return typeof at === 'string' ? at : undefined
}

/** every set of determinations a contract admits */
const combinations = (
  domains: readonly (readonly [string, readonly string[]])[],
): readonly Readonly<Record<string, string>>[] =>
  domains.reduce<readonly Readonly<Record<string, string>>[]>(
    (sets, [parameter, values]) =>
      sets.flatMap((set) => values.map((value) => ({ ...set, [parameter]: value }))),
    [{}],
  )

/**
 * The frozen table, once it is shown to answer everything its frozen contract
 * may ask of it.
 *
 * A plan is read years after it was written, and a table that lost a cell in
 * between would fail on whichever participant happened to need it. So the
 * whole of it is proven here, before anybody is scored.
 */
const provenTable = (frozen: FrozenCalculatorContract) =>
  Effect.gen(function* () {
    const table = yield* Schema.decodeUnknownEffect(frozenShape)(frozen.config).pipe(
      Effect.mapError(
        () => new CalculatorRuntimeError('integrity', 'the stored score table cannot be read'),
      ),
    )
    const domains = table.by.map((parameter) => {
      const schema = frozen.inputSchema.properties[parameter]
      return [parameter, schema !== undefined && 'enum' in schema ? schema.enum : []] as const
    })
    const answers =
      table.by.length === Object.keys(frozen.inputSchema.properties).length &&
      domains.every(([, values]) => values.length > 0) &&
      combinations(domains).every((input) => picked(table, input) !== undefined)
    return answers
      ? table
      : yield* Effect.fail(
          new CalculatorRuntimeError(
            'integrity',
            'the stored score table does not answer its own contract',
          ),
        )
  })

export const lookup1: CalculatorRegistration = {
  kind: 'calculator',
  ref: LOOKUP_REF,
  configSchema,
  // the table is its own runtime: nothing to acquire, nothing outside the
  // plan to prove
  bind: Effect.succeed({
    ref: LOOKUP_REF,
    compile: (config) =>
      Effect.gen(function* () {
        const table = config as ScoreTable
        if (tableIssues(table).length > 0) {
          return yield* Effect.fail(
            new CalculatorContractError('invariant', 'the score table is not finished'),
          )
        }
        const inputSchema = normalizeInputSchema(tableInputSchema(table))
        const outputSchema = normalizeAtomicSchema(SCORE_AMOUNT_SCHEMA)
        return {
          inputSchema,
          outputSchema,
          contractHash: contractHashOf({ inputSchema, outputSchema }),
          config: executed(table),
        }
      }),
    verify: (frozen) => Effect.asVoid(provenTable(frozen)),
    prepare: (frozen) =>
      Effect.map(provenTable(frozen), (table) => ({
        evaluate: (input) => {
          const amount = picked(table, input)
          return amount === undefined
            ? Effect.fail(
                new CalculatorEvaluationError('invariant', 'the score table has no such cell'),
              )
            : Effect.succeed(amount)
        },
      })),
  }),
}
