import { Exit, Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { firstScreen, type FirstRead } from '@qualy/web-rsc/first-screen'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { formulaApi } from './api.ts'
import FormulaEditorPage from './FormulaEditorPage.tsx'
import { Outline } from './workbench/Outline.tsx'
import { placeAt, type StatePlace } from './workbench/place.ts'

// The editor of a formula as a server draws it
// (docs/adr/0012-rsc-data-mode.md): the formula the address names, what was
// published of it last, against which its draft is said to be ahead or not,
// and the states of it the address has open. All of it is read as the page
// reads it and handed to it, so that its first frame has it. The code is drawn
// as words until the editor for it has arrived.

const namesFormula = Schema.is(uuidInput)

const formulaOf = (functionId: string) => {
  const read = { params: { functionId } }
  const key = queryKeyOf('assessmentFormula', 'getFormulaFunction', read)
  const exit = readApiExit(
    formulaApi,
    (client) => client.assessmentFormula.getFormulaFunction(read),
    { key },
  )
  return { key, exit }
}

const versionOf = (functionId: string, versionNo: number): FirstRead => {
  const read = { params: { functionId, versionNo: String(versionNo) } }
  const key = queryKeyOf('assessmentFormula', 'getFormulaVersion', read)
  const exit = readApiExit(
    formulaApi,
    (client) => client.assessmentFormula.getFormulaVersion(read),
    { key },
  )
  return { key, exit }
}

const revisionOf = (functionId: string, revisionNo: number): FirstRead => {
  const read = { params: { functionId, revisionNo: String(revisionNo) } }
  const key = queryKeyOf('assessmentFormula', 'getFormulaDraftRevision', read)
  const exit = readApiExit(
    formulaApi,
    (client) => client.assessmentFormula.getFormulaDraftRevision(read),
    { key },
  )
  return { key, exit }
}

/** the first page of what became of it, as the list that goes on below keeps it (`history/use-history.ts`) */
const historyOf = (functionId: string): FirstRead => {
  const read = { params: { functionId }, query: {} }
  const key = [...queryKeyOf('assessmentFormula', 'listFormulaHistory', read), 'pages']
  const exit = readApiExit(
    formulaApi,
    (client) => client.assessmentFormula.listFormulaHistory(read),
    { key },
  )
  return {
    key,
    exit: exit.then(Exit.map((first) => ({ pages: [first], pageParams: [undefined] }))),
  }
}

const statesOf = (functionId: string, of: StatePlace | null, latest: number | null) =>
  [...new Set([latest, of?.kind === 'release' ? of.versionNo : null])]
    .filter((versionNo) => versionNo !== null)
    .map((versionNo) => versionOf(functionId, versionNo))

export default function FormulaEditor({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const functionId = params['functionId']
  return firstScreen(<Outline />, async () => {
    const page = <FormulaEditorPage />
    // an address that cannot name a formula is not asked about
    if (functionId === undefined || !namesFormula(functionId)) return { page }
    const place = placeAt(renderRequest().url.searchParams.get('view') ?? '')
    const formula = formulaOf(functionId)
    const history = place.kind === 'versions' ? [historyOf(functionId)] : []
    const of = place.kind === 'versions' ? place.of : null
    const found = await formula.exit
    const latest = Exit.isSuccess(found) ? found.value.function.latestVersionNo : null
    return {
      page,
      reads: [
        formula,
        ...history,
        ...statesOf(functionId, of, latest),
        ...(of?.kind === 'revision' ? [revisionOf(functionId, of.revisionNo)] : []),
      ],
    }
  })
}
