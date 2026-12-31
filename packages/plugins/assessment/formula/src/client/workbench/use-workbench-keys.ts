import { useEffect, useEffectEvent } from 'react'
import { useLeaveGuard } from '@qualy/web-runtime'

const never = () => false

/** the key the whole page answers to, and the browser's question before it is left */
export const useWorkbenchKeys = ({
  onSave,
  leavingLoses,
}: {
  readonly onSave: () => void
  readonly leavingLoses: boolean
}): void => {
  // Cmd/Ctrl+S saves wherever the focus sits; asked in the capture phase,
  // before the editor swallows it.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const command = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
    if (!command || event.key.toLowerCase() !== 's') return
    event.preventDefault()
    onSave()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [])

  // What is not saved is kept in this browser and is there again when the page
  // is opened, so nobody is asked on the way to another one.
  useLeaveGuard({ when: leavingLoses, blocks: never })
}
