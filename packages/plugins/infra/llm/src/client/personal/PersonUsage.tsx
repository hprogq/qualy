'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { toast } from '@qualy/ui/toast'
import type { PersonContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { llmApi } from '../api.ts'
import { PersonalShare } from './PersonalShare.tsx'
import * as m from '#messages'

/** the same of somebody else, for whoever administers AI here, who can let it begin anew */
export default function PersonUsage({
  context: { userId, name, onChanged },
}: {
  context: PersonContext
}) {
  const api = useApi(llmApi)
  const query = useApiQuery(llmApi)
  const cache = useQueryClient()
  const params = { userId }
  const read = useQuery(query.llmFeatures.personAllowance.queryOptions({ params }))
  const [asking, ask] = useState(false)
  const reset = useApiMutation({
    mutationFn: () => api.llmFeatures.resetAllowance({ params }),
    onSuccess: () => {
      ask(false)
      toast.success(m.usage_resetDone())
      onChanged()
    },
    // they are gone, or AI is off by now: either is seen once it is read again
    onError: () => void toast.error(m.usage_resetFailed()),
    onSettled: () =>
      cache.invalidateQueries({ queryKey: query.llmFeatures.personAllowance.key({ params }) }),
  })
  const allowance = read.data?.allowance
  if (!allowance) return null
  return (
    <>
      <AsidePart
        name={m.usage_title()}
        {...(allowance.used === 0 && !allowance.spent
          ? {}
          : {
              tools: (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => ask(true)}
                  {...stylex.props(linkStyles.link)}
                >
                  {m.usage_reset()}
                </button>
              ),
            })}
      >
        <PersonalShare share={allowance} />
      </AsidePart>
      <ConfirmDialog
        open={asking}
        title={m.usage_resetAsk({ name })}
        description={m.usage_resetSays()}
        confirmLabel={m.usage_reset()}
        cancelLabel={commonMessages.action_cancel()}
        pending={reset.isPending}
        onCancel={() => ask(false)}
        onConfirm={() => reset.mutate()}
      />
    </>
  )
}
