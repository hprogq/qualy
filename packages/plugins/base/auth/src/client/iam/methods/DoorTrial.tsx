import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioKey } from '@qualy/ui/folio'
import * as commonMessages from '@qualy/web-i18n/messages'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { authApi } from '../../api.ts'
import type { Door } from './doors.ts'
import { doorRefusalWords } from './refusal-words.ts'
import { TrialFindings } from './TrialFindings.tsx'
import * as m from '#messages'

// Trying a door with an account of one's own before anybody else has to: what
// is about to happen, and, once the browser is back from the other side, how
// far it got.

const styles = stylex.create({
  says: { margin: 0, fontSize: 14, lineHeight: '22px' },
  quiet: { color: tokens.surfaceMutedForeground },
})

export function DoorTrial({
  door,
  trialId,
  onClose,
}: {
  door: Door
  /** the trial the browser is back from, by the address it came back to */
  trialId: string
  /** the result has been read, and leaves the address */
  onClose: () => void
}) {
  const api = useApi(authApi)
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const [asking, setAsking] = useState(false)
  const read = query.identity.getAuthProviderTrial.queryOptions({
    params: { providerId: door.id, trialId },
  })
  const found = useQuery({ ...read, enabled: trialId !== '', retry: false })
  const start = useApiMutation({
    mutationFn: () => api.identity.tryAuthProvider({ params: { providerId: door.id } }),
    // a document navigation by design: the address answers with a redirect to
    // the other side, which sends the browser back to this page
    onSuccess: ({ href }) => {
      window.location.assign(href)
    },
    onError: (error) => {
      toast.error(doorRefusalWords(error))
      setAsking(false)
      return queries.invalidateQueries({ queryKey: query.identity.key() })
    },
  })
  return (
    <>
      <FolioKey
        variant="outline"
        // what is not finished says so on its sheet
        disabled={door.setup !== 'complete'}
        label={m.trial_act()}
        onClick={() => setAsking(true)}
      />
      <FormDialog
        open={asking}
        title={m.trial_title({ name: door.name })}
        onClose={() => setAsking(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setAsking(false)}>
              {commonMessages.action_cancel()}
            </Button>
            <Button disabled={start.isPending || start.isSuccess} onClick={() => start.mutate()}>
              {m.trial_start()}
            </Button>
          </>
        }
      >
        <p {...stylex.props(styles.says)}>{m.trial_says()}</p>
        <p {...stylex.props(styles.says, styles.quiet)}>{m.trial_harmless()}</p>
      </FormDialog>
      <FormDialog
        open={trialId !== '' && !asking}
        waits={found.isPending}
        restfulFocus
        title={m.trial_title({ name: door.name })}
        onClose={onClose}
        footer={
          <>
            <Button
              variant="outline"
              disabled={start.isPending || start.isSuccess}
              onClick={() => start.mutate()}
            >
              {m.trial_again()}
            </Button>
            <Button onClick={onClose}>{m.trial_done()}</Button>
          </>
        }
      >
        {found.data === undefined ? (
          <p {...stylex.props(styles.says)}>
            {found.error?._tag === 'AUTH_PROVIDER_TRIAL_NOT_FOUND'
              ? m.trial_gone()
              : m.trial_unread()}
          </p>
        ) : (
          <TrialFindings found={found.data} serving={door.status === 'active'} />
        )}
      </FormDialog>
    </>
  )
}
