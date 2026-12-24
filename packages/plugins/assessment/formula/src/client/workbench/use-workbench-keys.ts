import { useEffect, useEffectEvent } from 'react'

/** the keys the whole page answers to, and the browser's question before it is left */
export const useWorkbenchKeys = ({
  onSave,
  onBack,
  leavingLoses,
}: {
  readonly onSave: () => void
  /** what Escape does; null where there is nothing to come back from */
  readonly onBack: (() => void) | null
  readonly leavingLoses: boolean
}): void => {
  // Cmd/Ctrl+S saves wherever the focus sits, and Escape comes back. Both are
  // asked in the capture phase: before the editor swallows the one, and before
  // a dialog has closed itself on the other and left the page to mistake the
  // same press for its own.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const command = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
    if (command && event.key.toLowerCase() === 's') {
      event.preventDefault()
      onSave()
      return
    }
    if (event.key !== 'Escape' || event.defaultPrevented || onBack === null) return
    if (event.target instanceof Element && event.target.closest('.monaco-editor') !== null) return
    if (document.querySelector('[role="dialog"], [role="menu"], [data-slot="popover-content"]'))
      return
    onBack()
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
