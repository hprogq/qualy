import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { basisApi, type Charter } from '../api.ts'
import { FileDrop, type Sending } from '../kit/FileDrop.tsx'
import { mayTryAgain, sendingWords, useSending } from '../library/use-sending.ts'
import * as m from '#messages'

/** another file for a charter that is there: once it has arrived it is its next edition */
export function NewEditionDialog({
  charter: { id: charterId, unit },
  onArrived,
  onClose,
}: {
  readonly charter: Charter
  readonly onArrived: () => void
  readonly onClose: () => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const toStore = useSending()
  const [sending, setSending] = useState<Sending | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  /** what stops the one that is on its way */
  const way = useRef<AbortController | null>(null)
  useEffect(() => () => way.current?.abort(), [])

  const bring = async (file: File) => {
    const own = new AbortController()
    way.current = own
    setFailure(null)
    setSending({ done: 0 })
    const again = () => queryClient.invalidateQueries({ queryKey: query.key() })
    try {
      const reservationId = await toStore(file, unit.id, {
        onProgress: (done) => setSending({ done }),
        signal: own.signal,
      })
      if (own.signal.aborted) return
      setSending({ done: null })
      await run(
        assessmentBasis.importCharterEdition({ params: { charterId }, payload: { reservationId } }),
      )
      onArrived()
      await again()
    } catch (error) {
      if (own.signal.aborted) return
      setSending(null)
      if (mayTryAgain(error)) return setFailure(sendingWords(error))
      // the charter is not what it was, and its page says what it is by now
      toast.error(sendingWords(error))
      onClose()
      void again()
    }
  }
  return (
    <FormDialog
      open
      restfulFocus
      title={m.edition_upload()}
      description={m.edition_uploadSays()}
      onClose={onClose}
      footer={
        <Button variant="outline" onClick={onClose}>
          {m.common_cancel()}
        </Button>
      }
    >
      <FileDrop
        hint={m.edition_uploadHint()}
        sending={sending}
        onFiles={([file]) => file !== undefined && void bring(file)}
      />
      <Feedback message={failure} />
    </FormDialog>
  )
}
