import { useList, useLocale } from '@qualy/web-i18n'
import type { ListedFormula } from '../../api.ts'
import { useShortWhen } from '../words/when-words.ts'
import { Few, LibraryTable } from './LibraryTable.tsx'
import { StandingTag } from './standing.tsx'
import { useParameterNames } from './use-parameter-names.ts'
import * as m from '#messages'

/** all of one's formulas: what each has to be told, where it is at work, and what was last published of it */
export function FormulaTable({
  formulas,
  onOpen,
}: {
  readonly formulas: readonly ListedFormula[]
  readonly onOpen: (formula: string) => void
}) {
  const locale = useLocale()
  const list = useList()
  const when = useShortWhen()
  const namesOf = useParameterNames()
  return (
    <LibraryTable
      name={m.binding_colFormula()}
      testId={{ table: 'formula-list', row: 'formula-row' }}
      rows={formulas.map((one) => ({ ...one, tag: <StandingTag formula={one} /> }))}
      rowMarks={(one) => ({
        'data-status': one.status,
        'data-published': one.latestVersionNo ?? undefined,
      })}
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
          key: 'uses',
          name: m.uses_title(),
          width: 178,
          yields: 'later',
          cell: ({ uses: { count, names } }) =>
            names.length > 0 ? list(names) : count > 0 ? m.release_usedBy({ count }) : null,
          said: ({ uses: { names } }) => (names.length > 0 ? list(names) : undefined),
        },
        {
          key: 'version',
          name: m.list_latestColumn(),
          width: 156,
          cell: (one) => one.latestReleaseName,
          said: (one) => one.latestReleaseName ?? undefined,
        },
        {
          key: 'when',
          name: m.list_updatedColumn(),
          width: 160,
          cell: (one) => when(one.updatedAt, locale),
        },
      ]}
    />
  )
}
