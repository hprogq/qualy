import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { TriangleAlertIcon } from 'lucide-react'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Facts } from '@qualy/ui/screen'
import { Textarea } from '@qualy/ui/textarea'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { sayFailure } from '../refusals.ts'
import { othersWords, ranksWords, useMoment, useWindowWords } from '../words.ts'

// The two acts people notice: letting a publication be seen, and ending it
// before its time. Each says what it will do before it is done.

const styles = stylex.create({
  body: { display: 'flex', flexDirection: 'column', gap: 16 },
  notice: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 8,
    margin: 0,
    fontSize: 13,
    lineHeight: 1.6,
    color: tokens.warningForeground,
  },
  icon: { width: 15, height: 15, flexShrink: 0, marginTop: 3 },
})

export function ConfirmPublishing({
  open,
  publication,
  onClose,
}: {
  open: boolean
  publication: PublicationDetail
  onClose: () => void
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const exact = useMoment()
  const when = useWindowWords()
  const { figures, audience, round, contentHash, revision } = publication
  const confirm = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication.confirmPublication({
        params: { publicationId: publication.id },
        payload: { contentHash, revision },
      }),
    onSuccess: ({ publication: { state } }) => {
      toast.success(state === 'open' ? m.confirm_doneOpen() : m.confirm_done())
      onClose()
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
  const warnings = [
    ...(figures.claims.undecided > 0
      ? [m.before_undecided({ count: figures.claims.undecided })]
      : []),
    ...(publication.replaces === null
      ? []
      : [m.before_replaces({ name: publication.replaces.name })]),
  ]
  return (
    <FormDialog
      open={open}
      title={m.confirm_title({ name: publication.name })}
      description={m.confirm_hint()}
      onClose={confirm.isPending ? () => {} : onClose}
      restfulFocus
      footer={
        <>
          <Button variant="outline" disabled={confirm.isPending} onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            data-testid="publication-confirm"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate()}
          >
            {confirm.isPending ? m.confirm_working() : m.act_confirm()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.body)}>
        <Facts
          columns={1}
          items={[
            { label: m.fact_asOf(), value: exact(publication.asOf) },
            { label: m.fact_people(), value: figures.people },
            { label: m.fact_window(), value: when(publication) },
            { label: m.fact_others(), value: othersWords(audience, round) },
            { label: m.fact_ranks(), value: ranksWords(audience, round) },
          ]}
        />
        {warnings.map((warning) => (
          <p key={warning} {...stylex.props(styles.notice)}>
            <TriangleAlertIcon aria-hidden {...stylex.props(styles.icon)} />
            {warning}
          </p>
        ))}
      </div>
    </FormDialog>
  )
}

export function EndDialog({
  open,
  publication,
  onClose,
}: {
  open: boolean
  publication: PublicationDetail
  onClose: () => void
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const end = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication.endPublication({
        params: { publicationId: publication.id },
        payload: { reason: reason.trim() },
      }),
    onSuccess: () => {
      toast.success(m.end_done())
      onClose()
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
  return (
    <FormDialog
      open={open}
      title={m.end_title({ name: publication.name })}
      description={m.end_hint()}
      onClose={end.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" disabled={end.isPending} onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            variant="destructive"
            data-testid="publication-end"
            disabled={reason.trim() === '' || end.isPending}
            onClick={() => end.mutate()}
          >
            {m.act_end()}
          </Button>
        </>
      }
    >
      <Field label={m.end_reason()} hint={m.end_reasonHint()} required>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            value={reason}
            rows={3}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  )
}
