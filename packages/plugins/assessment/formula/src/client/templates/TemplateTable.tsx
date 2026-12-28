import { useWhen } from '@qualy/web-runtime/when'
import type { FormulaTemplate } from '../../api.ts'
import { Few, LibraryTable } from '@qualy/web-table/library-table'
import { useParameterNames } from '../list/use-parameter-names.ts'
import * as m from '#messages'

/** all the formulas others offer: what each has to be told, whose it is, and its newest version */
export function TemplateTable({
  templates,
  onOpen,
}: {
  readonly templates: readonly FormulaTemplate[] | undefined
  readonly onOpen: (versionId: string) => void
}) {
  const when = useWhen()
  const namesOf = useParameterNames()
  return (
    <LibraryTable
      name={m.binding_colFormula()}
      testId={{ table: 'template-list', row: 'template-row' }}
      rows={templates?.map((one) => ({ ...one, id: one.versionId, name: one.functionName }))}
      onOpen={onOpen}
      columns={[
        {
          key: 'parameters',
          name: m.parameters_label(),
          width: 184,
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
          width: 104,
          cell: (one) => one.releaseName,
          said: (one) => one.releaseName,
        },
        {
          key: 'when',
          name: m.templates_publishedColumn(),
          width: 148,
          cell: (one) => when.lately(Date.parse(one.publishedAt)),
        },
      ]}
    />
  )
}
