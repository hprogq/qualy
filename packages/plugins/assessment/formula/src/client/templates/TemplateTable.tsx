import { useLocale } from '@qualy/web-i18n'
import type { FormulaTemplate } from '../../api.ts'
import { useShortWhen } from '../words/when-words.ts'
import { Few, LibraryTable } from '../list/LibraryTable.tsx'
import { useParameterNames } from '../list/use-parameter-names.ts'
import * as m from '#messages'

/** all the formulas others offer: what each has to be told, whose it is, and its newest version */
export function TemplateTable({
  templates,
  onOpen,
}: {
  readonly templates: readonly FormulaTemplate[]
  readonly onOpen: (versionId: string) => void
}) {
  const locale = useLocale()
  const when = useShortWhen()
  const namesOf = useParameterNames()
  return (
    <LibraryTable
      name={m.binding_colFormula()}
      testId={{ table: 'template-list', row: 'template-row' }}
      rows={templates.map((one) => ({ ...one, id: one.versionId, name: one.functionName }))}
      onOpen={onOpen}
      columns={[
        {
          key: 'parameters',
          name: m.parameters_label(),
          width: 212,
          yields: 'sooner',
          cell: (one) => <Few {...namesOf(one)} />,
          said: (one) => namesOf(one).words,
        },
        {
          key: 'author',
          name: m.templates_author(),
          width: 132,
          yields: 'later',
          cell: (one) => one.authorName,
          said: (one) => one.authorName ?? undefined,
        },
        {
          key: 'version',
          name: m.list_latestColumn(),
          width: 176,
          cell: (one) => one.releaseName,
          said: (one) => one.releaseName,
        },
        {
          key: 'when',
          name: m.templates_publishedColumn(),
          width: 160,
          cell: (one) => when(one.publishedAt, locale),
        },
      ]}
    />
  )
}
