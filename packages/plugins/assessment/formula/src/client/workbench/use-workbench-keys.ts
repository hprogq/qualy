import { useEffect, useEffectEvent } from 'react'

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

  useEffect(() => {
    if (!leavingLoses) return
    const listen = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', listen)
    return () => window.removeEventListener('beforeunload', listen)
  }, [leavingLoses])
}
