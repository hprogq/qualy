// Which fields one version of a claim answers differently from the one before
// it, by name: what somebody changed before they handed it in again.
//
// A field is the same field across versions of its form when it keeps its
// identity - its own id, or its key where it has none - so one renamed in
// between is not read as one taken away and another added.

interface FiledField {
  readonly id?: string
  readonly key?: string
  readonly label?: string
}

export interface FiledVersion {
  readonly formConfig: unknown
  readonly payload: unknown
}

const fieldsOf = (formConfig: unknown): readonly FiledField[] => {
  const fields = (formConfig as { fields?: unknown } | null | undefined)?.fields
  return Array.isArray(fields) ? (fields as readonly FiledField[]) : []
}

const answersOf = ({ formConfig, payload }: FiledVersion): ReadonlyMap<string, string> => {
  const said = (payload ?? {}) as Record<string, unknown>
  return new Map(
    fieldsOf(formConfig).flatMap((field): [string, string][] => {
      const identity = field.id ?? field.key
      if (identity === undefined || field.key === undefined) return []
      const value = Object.hasOwn(said, field.key) ? said[field.key] : undefined
      // blank and never answered are the same thing to have said
      const nothing =
        value === undefined ||
        value === null ||
        value === '' ||
        (Array.isArray(value) && value.length === 0)
      return [[identity, nothing ? '' : JSON.stringify(value)]]
    }),
  )
}

/** the names of the fields that read differently, in the later form's order */
export const changedFieldsOf = (before: FiledVersion, after: FiledVersion): readonly string[] => {
  const was = answersOf(before)
  const now = answersOf(after)
  return fieldsOf(after.formConfig).flatMap((field) => {
    const identity = field.id ?? field.key
    if (identity === undefined || (was.get(identity) ?? '') === (now.get(identity) ?? '')) return []
    return [field.label ?? field.key ?? identity]
  })
}
