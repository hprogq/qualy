'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { formulaApi } from './api.ts'
import { activeRead } from './list/reads.ts'
import { offeredRead } from './templates/reads.ts'

/** how many formulas the reader has and how many are offered, beside the pages that list them */
export default function FrontFigures({ context }: { context: NavigationBadgeContext }) {
  switch (context.navigationId) {
    case 'assessment-formula/list/nav':
      return <Own />
    case 'assessment-formula/templates/nav':
      return <Offered />
    default:
      return null
  }
}

function Own() {
  const query = useApiQuery(formulaApi).assessmentFormula
  const { data } = useQuery(query.listFormulaFunctions.queryOptions(activeRead))
  return data === undefined ? null : commonMessages.figure_many({ count: data.total })
}

function Offered() {
  const query = useApiQuery(formulaApi).assessmentFormula
  const { data } = useQuery(query.listFormulaTemplates.queryOptions(offeredRead))
  return data === undefined ? null : commonMessages.figure_many({ count: data.total })
}
