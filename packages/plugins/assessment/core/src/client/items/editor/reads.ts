import { FIXED_REF } from '../../../scoring/configuration.ts'
import type { ItemDto } from '../../entry/model.ts'
import { tableContract, tableIn } from '../table/scoring.ts'
import { configOf, itemTypeOf } from './draft/writing.ts'
import type { Contract, Draft, ScoringDraft } from './draft/shape.ts'

// What the page asks the server about a question as it is composed, and the
// name each answer is kept under.
//
// One place, because three readers have to agree on those names to the
// letter: the form asks as things change, the page's first html asks ahead
// of it, and the list beside the form reads what was answered to mark what
// is left to do. A name spelled differently in one of them is an answer
// asked for twice, or a mark that turns up late.

/** the arithmetic as the server takes it: a reference and what it is set to */
export const calculatorOf = (draft: Draft): { ref: string; config: unknown } =>
  draft.scoring.method === 'calculated'
    ? draft.scoring.calculator
    : { ref: FIXED_REF, config: { value: draft.fixedValue } }

/**
 * What the arithmetic takes, where the page can read that by itself: a table
 * says it, while only the server can say it of a formula.
 *
 * `unnamed` is what a condition goes by until it is named.
 */
export const ownContract = (scoring: ScoringDraft, unnamed = ''): Contract | null => {
  const table = tableIn(scoring)
  return table === null ? null : tableContract(table, unnamed)
}

/** whether there is a rule to ask the server about: one chosen, that is not a table */
export const asksContract = (draft: Draft): boolean =>
  draft.scoring.method === 'calculated' &&
  draft.scoring.configured &&
  tableIn(draft.scoring) === null

/** what the arithmetic takes, asked of the form it would be fed from */
export const contractRead = (
  batchId: string,
  draft: Draft,
  item: ItemDto | null,
  locale: string,
) => {
  const formConfig = configOf(draft, item, null, locale).formConfig
  const calculator = calculatorOf(draft)
  const itemType = itemTypeOf(draft, item)
  return {
    /** the form, spelled the way it is compared */
    form: JSON.stringify(formConfig),
    /** the key, for the form as it was when it was last asked about */
    keyOf: (form: string) => [
      'assessment',
      'scoring-preview',
      batchId,
      item?.id ?? 'new',
      itemType,
      form,
      calculator.ref,
      JSON.stringify(calculator.config),
    ],
    payload: {
      itemType,
      formConfig,
      calculator,
      ...(item === null ? {} : { itemId: item.id }),
    },
  }
}

/** the whole composition, read by the server the way a save would read it */
export const checkRead = (
  batchId: string,
  draft: Draft,
  item: ItemDto | null,
  contract: Contract | null,
  locale: string,
) => {
  const config = configOf(draft, item, contract, locale)
  const itemType = itemTypeOf(draft, item)
  return {
    /** the composition, spelled the way it is compared */
    saying: JSON.stringify([itemType, draft.scoreGroupId, config]),
    keyOf: (saying: string) => ['assessment', 'item-check', batchId, item?.id ?? 'new', saying],
    payload: {
      itemType,
      scoreGroupId: draft.scoreGroupId,
      config,
      ...(item === null ? {} : { itemId: item.id }),
    },
  }
}

/**
 * A few made-up records tried on the composition as it stands.
 *
 * What the question says about itself is left out: no score is read from
 * it, and a sentence being typed there would ask for every score again.
 */
export const trialRead = (
  batchId: string,
  item: ItemDto | null,
  composed: { readonly itemType: string; readonly config: ReturnType<typeof configOf> },
  records: readonly {
    readonly payload: unknown
    readonly recognition: Readonly<Record<string, unknown>>
  }[],
) => {
  const { displayConfig: _words, ...config } = composed.config
  const { itemType } = composed
  return {
    /** the trial, spelled the way it is compared */
    saying: JSON.stringify([itemType, config, records]),
    keyOf: (saying: string) => ['assessment', 'item-trial', batchId, item?.id ?? 'new', saying],
    payload: { itemType, config, records, ...(item === null ? {} : { itemId: item.id }) },
  }
}
