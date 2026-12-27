import { useState } from 'react'
import { ConfirmDialog, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { useLingering } from '@qualy/ui/use-lingering'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { directoryApi } from '../api.ts'
import * as m from '#messages'

/** takes back the people an import made */
function Reverse({
  importId,
  filename,
  open,
  onDone,
  onClose,
}: {
  importId: string
  filename: string
  open: boolean
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(directoryApi)
  const query = useApiQuery(directoryApi)
  const [reason, setReason] = useState('')
  const plan = useQuery({
    ...query.directory.previewUserImportReversal.queryOptions({ params: { importId } }),
    enabled: open,
    staleTime: 0,
  })
  const act = useApiMutation({
    mutationFn: () =>
      api.directory.reverseUserImport({
        params: { importId },
        payload: { reason: reason.trim() },
      }),
    onSuccess: async ({ retired }) => {
      toast.success(m.reverse_done({ retired }))
      onClose()
      await onDone()
    },
    onError: (error) => {
      switch (error._tag) {
        case 'LAST_ADMINISTRATOR':
          return void toast.error(m.error_lastAdministrator())
        case 'USER_IMPORT_NOT_FOUND':
          return void toast.error(m.error_notFound())
        default:
          assertNever(error)
      }
    },
  })
  const found = plan.data
  const nobody = found !== undefined && found.toRetire === 0
  return (
    <FormDialog
      open={open}
      waits={found === undefined && !plan.isError}
      title={m.reverse_title({ name: filename })}
      description={
        nobody
          ? m.reverse_nothing()
          : m.reverse_hint({
              count: found?.toRetire ?? 0,
              bindings: found?.withBindings ?? 0,
              grants: found?.withGrants ?? 0,
            })
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {nobody ? commonMessages.action_close() : commonMessages.action_cancel()}
          </Button>
          {!nobody && (
            <Button
              variant="destructive"
              disabled={found === undefined || reason.trim() === '' || act.isPending}
              onClick={() => act.mutate()}
            >
              {m.reverse_confirm()}
            </Button>
          )}
        </>
      }
    >
      {!nobody && (
        <Field label={m.reverse_reason()} required>
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.currentTarget.value)}
            />
          )}
        </Field>
      )}
    </FormDialog>
  )
}

export function RecordActs({
  importId,
  filename,
  asking,
  onDone,
  onClose,
}: {
  importId: string
  filename: string
  asking: 'reverse' | 'clean' | null
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  const api = useApi(directoryApi)
  const shown = useLingering(asking)
  const clean = useApiMutation({
    mutationFn: () => api.directory.cleanUserImportNodes({ params: { importId } }),
    onSuccess: async ({ deleted, retained }) => {
      toast.success(m.clean_done({ deleted, retained: retained.length }))
      onClose()
      await onDone()
    },
    onError: (error) => {
      switch (error._tag) {
        case 'USER_IMPORT_NOT_FOUND':
          return void toast.error(m.error_notFound())
        default:
          assertNever(error._tag)
      }
    },
  })
  return (
    <>
      {shown === 'reverse' && (
        <Reverse
          importId={importId}
          filename={filename}
          open={asking === 'reverse'}
          onDone={onDone}
          onClose={onClose}
        />
      )}
      <ConfirmDialog
        open={asking === 'clean'}
        tone="destructive"
        title={m.clean_title()}
        description={m.clean_hint()}
        confirmLabel={m.clean_confirm()}
        cancelLabel={commonMessages.action_cancel()}
        pending={clean.isPending}
        onCancel={onClose}
        onConfirm={() => clean.mutate()}
      />
    </>
  )
}
