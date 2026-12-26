import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { ConfirmDialog as AskFirst, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { sayFailure } from '../refusals.ts'
import * as m from '#messages'

// The two acts on a publication that cannot be taken back: ending one people
// are reading, and deleting a draft nobody has seen.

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
            placeholder={m.end_reasonWrite()}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  )
}

export function RemoveDialog({
  open,
  publication,
  onClose,
  onGone,
}: {
  open: boolean
  publication: PublicationDetail
  onClose: () => void
  onGone: () => void
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const remove = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication.deletePublication({ params: { publicationId: publication.id } }),
    onSuccess: () => {
      toast.success(m.remove_done())
      onGone()
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
  return (
    <AskFirst
      open={open}
      title={m.remove_title({ name: publication.name })}
      description={m.remove_hint()}
      confirmLabel={m.act_remove()}
      cancelLabel={commonMessages.action_cancel()}
      pending={remove.isPending}
      tone="destructive"
      onConfirm={() => remove.mutate()}
      onCancel={onClose}
    />
  )
}
