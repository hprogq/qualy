import type { FormulaTemplateDetail } from '../../api.ts'
import * as m from '#messages'

export type TemplateSide = 'parameters' | 'examples' | 'versions' | 'copies'

/** the tabs there are for one, each with how many it holds */
export const templateSides = ({
  parameters,
  examples,
  versionCount,
  copyCount,
}: FormulaTemplateDetail) =>
  [
    {
      key: 'parameters',
      label: m.parameters_label(),
      count: Object.keys(parameters.properties).length,
    },
    { key: 'examples', label: m.editor_tests(), count: examples.length },
    { key: 'versions', label: m.version_label(), count: versionCount },
    ...(copyCount === 0
      ? []
      : [{ key: 'copies' as const, label: m.templates_copies(), count: copyCount }]),
  ] as const
