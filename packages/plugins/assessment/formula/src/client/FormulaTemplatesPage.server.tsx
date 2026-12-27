import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { formulaApi } from './api.ts'
import FormulaTemplatesPage from './FormulaTemplatesPage.tsx'
import { offeredRead, tableRead, templatePlaceOf, templateRead } from './templates/reads.ts'

// The formulas others offer as a server draws them
// (docs/adr/0012-rsc-data-mode.md): the list, and whatever the address has
// open or looks for, read as the page reads it and handed to it.

const namesTemplate = Schema.is(uuidInput)

const listed = (read: ReturnType<typeof tableRead>) => {
  const key = queryKeyOf('assessmentFormula', 'listFormulaTemplates', read)
  return {
    key,
    exit: readApiExit(formulaApi, (client) => client.assessmentFormula.listFormulaTemplates(read), {
      key,
    }),
  }
}

const opened = (versionId: string) => {
  const read = templateRead(versionId)
  const key = queryKeyOf('assessmentFormula', 'getFormulaTemplate', read)
  return {
    key,
    exit: readApiExit(formulaApi, (client) => client.assessmentFormula.getFormulaTemplate(read), {
      key,
    }),
  }
}

export default async function Templates() {
  const { searchParams } = renderRequest().url
  const place = templatePlaceOf((key) => searchParams.get(key) ?? '')
  const handed = await answersOf([
    listed(offeredRead),
    ...(place.search === '' && place.page === 1 ? [] : [listed(tableRead(place))]),
    ...(namesTemplate(place.template) ? [opened(place.template)] : []),
  ])
  return (
    <QueryHydration {...handed}>
      <FormulaTemplatesPage />
    </QueryHydration>
  )
}
