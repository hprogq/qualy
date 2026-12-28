import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { formulaApi } from './api.ts'
import type { archivedRead, tableRead as formulasRead } from './list/reads.ts'
import type { tableRead as templatesRead } from './templates/reads.ts'

// The two lists of the library as a server reads them, for their own pages and
// for the page that says how many there are of each.

/** a page of the formulas somebody has written */
export const formulasListed = (read: typeof archivedRead | ReturnType<typeof formulasRead>) => {
  const key = queryKeyOf('assessmentFormula', 'listFormulaFunctions', read)
  return {
    key,
    exit: readApiExit(formulaApi, (client) => client.assessmentFormula.listFormulaFunctions(read), {
      key,
    }),
  }
}

/** a page of the ones others offer */
export const templatesListed = (read: ReturnType<typeof templatesRead>) => {
  const key = queryKeyOf('assessmentFormula', 'listFormulaTemplates', read)
  return {
    key,
    exit: readApiExit(formulaApi, (client) => client.assessmentFormula.listFormulaTemplates(read), {
      key,
    }),
  }
}
