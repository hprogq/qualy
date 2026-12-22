'use client'
import * as stylex from '@stylexjs/stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Api } from '@qualy/api-kit/local'
import { formulaApiGroup } from '@qualy/plugin-assessment-formula/api'
import type {
  FormulaEditorProposal,
  FormulaEditorPanelContext,
} from '@qualy/plugin-assessment-formula/surfaces'
import type { ChangeContext } from '@qualy/ui-contract'
import { ConfirmDialog } from '@qualy/ui/admin'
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

const styles = stylex.create({
  actions: { display: 'flex', gap: 8, marginTop: 12 },
  button: { flex: '1 1 0', minWidth: 0 },
})
const client = Api.local(formulaApiGroup)
export default function Change({ context }: { context: ChangeContext }) {
  return context.object.type === 'formula' ? <Actions {...context} /> : null
}
function Actions({ object, status, review }: ChangeContext) {
  const phone = useIsBelow(768)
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
  const [asking, ask] = useState(false)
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
  const undoable =
    status === null &&
    draft?.status === 'active' &&
    draft.latestVersionNo === null &&
    String(draft.draftRevision) === object.version
  if (here && !undoable) return null
  const open = () => {
    if (status === 'pending') review()
    else if (window.matchMedia('(max-width: 1199px)').matches) updateAssistant({ open: false })
    navigate('assessment-formula/editor', { params })
  }
  return (
    <div {...stylex.props(styles.actions)}>
      {!here && (
        <Button
          size={phone ? 'lg' : 'sm'}
          className={stylex.props(styles.button).className}
          onClick={open}
        >
          {status === 'pending' ? m.cardCompare() : m.cardOpen()}
        </Button>
      )}
      {undoable && (
        <Button
          size={phone ? 'lg' : 'sm'}
          className={stylex.props(styles.button).className}
          variant="outline"
          disabled={archive.isPending}
          onClick={() => ask(true)}
        >
          {m.cardUndo()}
        </Button>
      )}
      <ConfirmDialog
        open={asking}
        title={m.cardArchive()}
        confirmLabel={m.cardUndo()}
        cancelLabel={m.cardKeep()}
        tone="destructive"
        pending={archive.isPending}
        onConfirm={() => {
          ask(false)
          archive.mutate()
        }}
        onCancel={() => ask(false)}
      />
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
