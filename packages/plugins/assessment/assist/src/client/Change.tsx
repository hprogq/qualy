'use client'
import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Api } from '@qualy/api-kit/local'
import { formulaApiGroup } from '@qualy/plugin-assessment-formula/api'
import type {
  FormulaEditorProposal,
  FormulaEditorPanelContext,
} from '@qualy/plugin-assessment-formula/surfaces'
import type { ChangeContext } from '@qualy/ui-contract'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import {
  usePageNavigate,
  useApi,
  useApiMutation,
  useApiQuery,
  useAssistant,
  updateAssistant,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'

const client = Api.local(formulaApiGroup)
export default function Change({ context }: { context: ChangeContext }) {
  return context.object.type === 'formula' ? <Actions {...context} /> : null
}
function Actions({ object, status, review }: ChangeContext) {
  const navigate = usePageNavigate()
  const api = useApi(client).assessmentFormula
  const cache = useQueryClient()
  const q = useApiQuery(client).assessmentFormula
  const params = { functionId: object.id }
  const detail = useQuery({
    ...q.getFormulaFunction.queryOptions({ params }),
    enabled: status === null,
    retry: false,
  })
  const draft = detail.data?.function
  const archive = useApiMutation({
    mutationFn: () => api.setFormulaFunctionStatus({ params, payload: { status: 'archived' } }),
    onSuccess: () => toast.success(m.cardArchived()),
    onError: () => toast.error(m.cardError()),
    onSettled: () => cache.invalidateQueries({ queryKey: q.key() }),
  })
  const { location, open: visible } = useAssistant()
  const here = location?.type === object.type && location.id === object.id
  const shown = useRef(false)
  useEffect(() => {
    if (!here || status !== 'pending') {
      shown.current = false
      return
    }
    if (visible && !shown.current) {
      shown.current = true
      review()
    }
  }, [here, status, visible, review])
  const open = () => {
    if (status === 'pending') review()
    else if (window.matchMedia('(max-width: 960px)').matches) updateAssistant({ open: false })
    navigate('assessment-formula/editor', { params })
  }
  return (
    <div>
      {!here && (
        <Button size="sm" variant="outline" onClick={open}>
          {status === 'pending' ? m.cardCompare() : m.cardOpen()}
        </Button>
      )}
      {status === null &&
        draft?.status === 'active' &&
        draft.latestVersionNo === null &&
        String(draft.draftRevision) === object.version && (
          <Button
            size="sm"
            variant="ghost"
            disabled={archive.isPending}
            onClick={() => {
              if (window.confirm(m.cardArchive())) archive.mutate()
            }}
          >
            {m.cardUndo()}
          </Button>
        )}
      {draft?.status === 'archived' && m.cardArchived()}
    </div>
  )
}

export function Review({ context }: { context: FormulaEditorPanelContext }) {
  const { review } = useAssistant()
  useEffect(() => {
    if (
      context.panel !== 'review' ||
      review?.object.type !== 'formula' ||
      review.object.id !== context.functionId
    )
      return
    const { baseRevision, proposal } = review.artifact as {
      baseRevision: number
      proposal: FormulaEditorProposal
    }
    updateAssistant({ review: undefined })

    if (context.reviewing) {
      if (context.reviewing.ref !== proposal.ref) toast.error(m.cardBusy())
      return
    }
    context.review({
      ...proposal,
      title: m.cardTitle(),
      comparePublished: true,
      saveFrom: { ref: 'assistant:' + review.conversationId, revision: baseRevision },
      onDecision: review.report,
    })
  }, [context, review])
  return null
}
