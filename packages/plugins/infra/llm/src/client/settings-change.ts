import { useQueryClient } from '@tanstack/react-query'
import { assertNever } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import type { InstitutionDetails, SettingsChange } from '../api.ts'
import { llmApi } from './api.ts'
import * as m from '#messages'

// One change to the settings: asked about first, then made with the digest
// of what was shown. The server decides whether anything has to be read
// again; the screen only draws its answer.

export type DetailsField = keyof InstitutionDetails

/** enough to ask the server about; whether it is right is the server's to say */
export const filledIn = (details: InstitutionDetails) =>
  details.legalName.trim().length >= 2 &&
  details.department.trim().length >= 1 &&
  details.contact.trim().length >= 3

const DONE = {
  enable: m.done_enable,
  disable: m.done_disable,
  open: m.done_open,
  close: m.done_close,
  details: m.done_details,
  reconfirm: m.done_reconfirm,
  everyone: m.done_everyone,
  roles: m.done_roles,
} as const

export const FIELD_ERROR = {
  legalName: m.error_legalName,
  department: m.error_department,
  contact: m.error_contact,
} as const

type Refused =
  | { readonly _tag: 'LLM_TENANT_DETAILS_INVALID'; readonly field: DetailsField }
  | { readonly _tag: 'LLM_TENANT_NOTICE_CHANGED' }
  | { readonly _tag: 'LLM_TENANT_UNAVAILABLE' }

export function useSettingsChange(handlers: {
  /** it is made: put away whatever asked for it */
  readonly onDone: () => void
  /** the terms moved while they were being read; they have to be read again */
  readonly onStale?: () => void
  /** it cannot be made as things stand now */
  readonly onUnavailable?: () => void
  readonly onInvalid?: (field: DetailsField) => void
}) {
  const api = useApi(llmApi)
  const cache = useQueryClient()
  const refused = (error: Refused) => {
    switch (error._tag) {
      case 'LLM_TENANT_DETAILS_INVALID':
        if (handlers.onInvalid) handlers.onInvalid(error.field)
        else toast.error(FIELD_ERROR[error.field]())
        return
      case 'LLM_TENANT_NOTICE_CHANGED':
        toast.error(m.error_noticeChanged())
        handlers.onStale?.()
        return
      case 'LLM_TENANT_UNAVAILABLE':
        toast.error(m.error_unavailable())
        handlers.onUnavailable?.()
        return
      default:
        assertNever(error)
    }
  }
  const preview = useApiMutation({
    mutationFn: (change: SettingsChange) => api.llmFeatures.previewSettings({ payload: change }),
    onError: refused,
  })
  const make = useApiMutation({
    mutationFn: ({ digest, ...change }: SettingsChange & { readonly digest?: string }) =>
      api.llmFeatures.changeSettings({
        payload: { ...change, ...(digest === undefined ? {} : { digest, accepted: true }) },
      }),
    onSuccess: (_result, change) => {
      toast.success(DONE[change.kind]())
      handlers.onDone()
    },
    onError: refused,
    // the switch decides what the whole page around it offers, the
    // assistant's own key included
    onSettled: () => void cache.invalidateQueries(),
  })
  return { preview, make }
}
