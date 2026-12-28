import type { DictionaryColumn } from '../../api.ts'
import { KIND, roleWords } from '../../words/dictionary-words.ts'
import * as m from '#messages'

/** what is otherwise about the columns of one edition than of another, a line to each thing */
export const columnChanges = (
  from: readonly DictionaryColumn[],
  to: readonly DictionaryColumn[],
): readonly string[] => {
  const was = new Map(from.map((column) => [column.key, column]))
  const is = new Set(to.map(({ key }) => key))
  return [
    ...to.flatMap((column) => {
      const before = was.get(column.key)
      const { name } = column
      if (before === undefined) return [m.columns_diffAdded({ name })]
      return [
        ...(before.name === name ? [] : [m.columns_diffRenamed({ from: before.name, to: name })]),
        ...(before.kind === column.kind
          ? []
          : [
              m.columns_diffKind({
                name,
                from: KIND[before.kind][0](),
                to: KIND[column.kind][0](),
              }),
            ]),
        ...(before.role === column.role || column.role === null
          ? []
          : [m.columns_diffRole({ name, role: roleWords(column.role) })]),
        ...((before.options ?? []).join('\n') === (column.options ?? []).join('\n') ||
        column.kind !== 'choice'
          ? []
          : [m.columns_diffOptions({ name })]),
      ]
    }),
    ...from.flatMap(({ key, name }) => (is.has(key) ? [] : [m.columns_diffRemoved({ name })])),
  ]
}
