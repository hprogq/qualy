import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { formulaApi } from './api.ts'
import FormulaListPage from './FormulaListPage.tsx'
import { activeRead, archivedRead, formulaRead, listPlaceOf, searchRead } from './list/reads.ts'

// The formulas somebody has written as a server draws them
// (docs/adr/0012-rsc-data-mode.md): the list, and whatever the address has open
// or looks for, read as the page reads it and handed to it.

const namesFormula = Schema.is(uuidInput)

type ListRead = typeof activeRead | typeof archivedRead | ReturnType<typeof searchRead>

const listed = (read: ListRead) => {
  const key = queryKeyOf('assessmentFormula', 'listFormulaFunctions', read)
  return {
    key,
    exit: readApiExit(formulaApi, (client) => client.assessmentFormula.listFormulaFunctions(read), {
      key,
    }),
  }
}

const opened = (functionId: string) => {
  const read = formulaRead(functionId)
  const key = queryKeyOf('assessmentFormula', 'getFormulaFunction', read)
  return {
    key,
    exit: readApiExit(formulaApi, (client) => client.assessmentFormula.getFormulaFunction(read), {
      key,
    }),
  }
}

export default async function Library() {
  const { searchParams } = renderRequest().url
  const place = listPlaceOf((key) => searchParams.get(key) ?? '')
  const handed = await answersOf([
    listed(activeRead),
    listed(archivedRead),
    ...(place.search === '' ? [] : [listed(searchRead(place))]),
    ...(namesFormula(place.formula) ? [opened(place.formula)] : []),
  ])
  return (
    <QueryHydration {...handed}>
      <FormulaListPage />
    </QueryHydration>
  )
}
