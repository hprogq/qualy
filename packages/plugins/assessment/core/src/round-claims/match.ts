import { identityPartsOf, type LinePart } from '../entry/identity.ts'

// Where the words somebody looked for are in a claim, when a line would not
// show it: a list that finds a claim and does not say why is not believed.

interface FormField {
  readonly id?: string
  readonly key?: string
  readonly label?: string
}

interface Said {
  readonly itemTitle: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly payload: unknown
  readonly formConfig: unknown
  readonly displayConfig: unknown
}

/** the field the words are in, by its name; null where the line shows them already */
export const matchOf = (
  claim: Said,
  /** what the line calls the claim, of which it shows the first part */
  name: readonly LinePart[],
  words: string,
): { readonly name: string; readonly value: string } | null => {
  const sought = words.trim().toLowerCase()
  if (sought === '') return null
  const holds = (text: string | null | undefined) => text?.toLowerCase().includes(sought) === true
  if (
    [name[0]?.value, claim.itemTitle, claim.participantName, claim.businessNo, claim.unitName].some(
      holds,
    )
  )
    return null
  return answersOf(claim).find(({ value }) => holds(value)) ?? null
}

/** what a claim says in each of its fields, in words, by the fields' names; what is left blank is left out */
export const answersOf = (
  claim: Pick<Said, 'payload' | 'formConfig'>,
): readonly { readonly name: string; readonly value: string }[] => {
  const fields = (claim.formConfig as { fields?: unknown } | null | undefined)?.fields
  return (Array.isArray(fields) ? (fields as readonly FormField[]) : []).flatMap((field) => {
    const id = field.id ?? field.key ?? ''
    // read by the claim's own projection, as if the question named it by this
    const [part] = identityPartsOf({
      ...claim,
      displayConfig: { entrySummary: { fieldIds: [id] } },
    })
    return part === undefined ? [] : [{ name: field.label ?? id, value: part.value }]
  })
}
