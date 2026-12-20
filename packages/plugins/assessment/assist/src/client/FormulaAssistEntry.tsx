'use client'
import { SparklesIcon } from 'lucide-react'
import { useApiQuery, usePageNavigate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import type { FormulaEditorActionsContext } from '@qualy/plugin-assessment-formula/surfaces'
import { assistApi } from './api.ts'
import * as m from '#messages'

// The way from a formula's editor to having it reviewed. What is reviewed is
// the saved draft, so while the editor holds unsaved changes the entry says
// so rather than taking the reader somewhere that would not show them. Where
// the institution cannot use models for this, there is no entry at all.

export default function FormulaAssistEntry({ context }: { context: FormulaEditorActionsContext }) {
  const goto = usePageNavigate()
  const query = useApiQuery(assistApi)
  const reviews = useQuery(
    query.assist.listFormulaCandidates.queryOptions({
      params: { functionId: context.functionId },
      query: { limit: '1' },
    }),
  )
  if (reviews.data?.availability.state !== 'ready') return null
  const hint = context.dirty ? m.formula_entryUnsaved() : undefined
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="formula-assist-open"
      disabled={context.archived || context.dirty}
      title={hint}
      onClick={() =>
        goto('assessment-assist/formula-candidates', { params: { functionId: context.functionId } })
      }
    >
      <SparklesIcon aria-hidden />
      {context.narrow ? null : m.formula_entry()}
    </Button>
  )
}
