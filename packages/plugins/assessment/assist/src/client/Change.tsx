'use client'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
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
import { Skeleton } from '@qualy/ui/skeleton'
import { toast } from '@qualy/ui/toast'
import {
  usePageCurrent,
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
  steps: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    marginTop: 12,
    marginBottom: 0,
    padding: 0,
    listStyle: 'none',
    fontSize: 12.5,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
  },
  step: { display: 'flex', alignItems: 'flex-start', gap: 8 },
  number: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 18,
    height: 18,
    marginTop: 1,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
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
  // On the formula's own editor. The address says so from the server's
  // first frame; the page's word to the assistant follows after hydration.
  const onPage = usePageCurrent('assessment-formula/editor', params)
  const here = onPage || (location?.type === object.type && location.id === object.id)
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
  // on the page where it is reviewed: how, in the order it is done
  if (here && status === 'pending')
    return (
      <ol data-testid="formula-review-steps" {...stylex.props(styles.steps)}>
        {[m.cardStepCode(), m.cardStepExamples(), m.cardStepDecide()].map((words, i) => (
          <li key={i} {...stylex.props(styles.step)}>
            <span aria-hidden {...stylex.props(styles.number)}>
              {i + 1}
            </span>
            {words}
          </li>
        ))}
      </ol>
    )
  // whether a new draft can still be undone is read from the draft itself;
  // until then its keys hold their place
  const size = phone ? 'lg' : 'sm'
  if (status === null && detail.isPending)
    return (
      <div aria-hidden data-testid="assistant-card-keys-loading" {...stylex.props(styles.actions)}>
        <Skeleton height={phone ? 40 : 32} {...stylex.props(styles.button)} />
        {here ? null : <Skeleton height={phone ? 40 : 32} {...stylex.props(styles.button)} />}
      </div>
    )
  if (here && !undoable) return null
  const open = () => {
    if (status === 'pending') review()
    else if (window.matchMedia('(max-width: 1199px)').matches) updateAssistant({ open: false })
    navigate('assessment-formula/editor', { params })
  }
  return (
    <div {...stylex.props(styles.actions)}>
      {!here && (
        <Button size={size} className={stylex.props(styles.button).className} onClick={open}>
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
      mark: 'sparkles',
      comparePublished: true,
      saveFrom: { ref: 'assistant:' + review.conversationId, revision: baseRevision },
      onDecision: review.report,
    })
  }, [context, review])
  return null
}
