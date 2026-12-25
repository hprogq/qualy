// What a form demands before it may be handed in, and what of that somebody
// has yet to say. By the evidence driver's own rule for an answer that is not
// there (evidence/src/driver.ts), so a draft called complete here is not then
// refused for a blank: a text of spaces and a list of no files say nothing.
// Whether an answer that is there is a good one is the driver's to say.
//
// Pure, for the server's to-do list and the page alike.

interface AskedField {
  readonly id?: unknown
  readonly key?: unknown
  readonly label?: unknown
  readonly type?: unknown
  readonly required?: unknown
}

export interface Required {
  /** how many fields the form demands */
  readonly total: number
  /** the names of those without an answer, in the form's order */
  readonly missing: readonly string[]
}

const fieldsOf = (formConfig: unknown): readonly AskedField[] => {
  const fields = (formConfig as { fields?: unknown } | null | undefined)?.fields
  return Array.isArray(fields) ? (fields as readonly AskedField[]) : []
}

/** a field's identity across versions of its form: its id, or its founding key */
const identityOf = (field: AskedField) => field.id ?? field.key

const blank = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && value.length === 0)

/**
 * @param asks the form as it stands now, which is what handing in is held to
 * @param filed the answers so far, and the form they were written under: a
 * field renamed since then keeps its answer, one of another kind does not
 */
export const requiredOf = (
  asks: unknown,
  filed: { readonly formConfig: unknown; readonly payload: unknown },
): Required => {
  const answers = (
    typeof filed.payload === 'object' && filed.payload !== null ? filed.payload : {}
  ) as Record<string, unknown>
  const answered = new Map(
    fieldsOf(filed.formConfig).flatMap((field): [unknown, unknown][] =>
      // a field's key is a word somebody chose, and an object answers to some
      // of those by itself
      typeof field.key === 'string' && Object.hasOwn(answers, field.key)
        ? [[identityOf(field), { type: field.type, value: answers[field.key] }]]
        : [],
    ),
  ) as ReadonlyMap<unknown, { readonly type: unknown; readonly value: unknown }>
  const demanded = fieldsOf(asks).filter((field) => field.required === true)
  return {
    total: demanded.length,
    missing: demanded
      .filter((field) => {
        const said = answered.get(identityOf(field))
        return said === undefined || said.type !== field.type || blank(said.value)
      })
      .map((field) => (typeof field.label === 'string' ? field.label : String(field.key))),
  }
}
