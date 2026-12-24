import { ENUM_LABELS, inputOrder, type NormalizedInputSchema } from '@qualy/value-schema'

// What a person reads of a formula's parameters.
//
// A published version is offered to people configuring a question who never
// see the source: a parameter with no title, or an option with no words for
// it, could only reach them under the name the source uses - and asking
// somebody to configure `a` is asking them to guess what the author meant. So
// a formula is not published until every parameter and every option has its
// words, and no two of them wear the same ones, in the default language.
//
// One module, two readers: publishing refuses on it, and the editor shows the
// author the same list before they press the button.

export interface ParameterWordIssue {
  readonly path: string
  readonly reason:
    | 'parameter-title-missing'
    | 'parameter-title-duplicate'
    | 'choice-label-missing'
    | 'choice-label-duplicate'
}

export const parameterWordIssues = (
  parameters: NormalizedInputSchema,
): readonly ParameterWordIssue[] => {
  const issues: ParameterWordIssue[] = []
  const titles = new Set<string>()
  for (const name of inputOrder(parameters)) {
    const parameter = parameters.properties[name]!
    const at = `properties.${name}`
    const title = parameter.title?.trim() ?? ''
    if (title === '') issues.push({ path: `${at}.title`, reason: 'parameter-title-missing' })
    else if (titles.has(title)) {
      issues.push({ path: `${at}.title`, reason: 'parameter-title-duplicate' })
    } else titles.add(title)
    if (!('enum' in parameter)) continue
    const labels = new Set<string>()
    for (const option of parameter.enum) {
      const label = parameter[ENUM_LABELS]?.[option]?.trim() ?? ''
      const path = `${at}.${ENUM_LABELS}.${option}`
      if (label === '') issues.push({ path, reason: 'choice-label-missing' })
      else if (labels.has(label)) issues.push({ path, reason: 'choice-label-duplicate' })
      else labels.add(label)
    }
  }
  return issues
}
