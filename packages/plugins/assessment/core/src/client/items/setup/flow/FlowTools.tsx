import { useState } from 'react'
import { CopyIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { useLingering } from '@qualy/ui/use-lingering'
import type { Setup } from '../setup.ts'
import { ReuseWindow } from './ReuseWindow.tsx'
import * as m from '#messages'

/** taking over the way another question of the round goes */
export function FlowTools({ setup, short = false }: { setup: Setup; short?: boolean }) {
  const [open, setOpen] = useState(false)
  const [turn, setTurn] = useState(0)
  const shown = useLingering(open ? true : null)
  return (
    <>
      <Button
        variant="ghost"
        aria-haspopup="dialog"
        aria-label={m.setup_reuseOther()}
        data-testid="flow-reuse"
        onClick={() => {
          setTurn((count) => count + 1)
          setOpen(true)
        }}
      >
        {!short && <CopyIcon aria-hidden size={15} />}
        {short ? m.setup_reuseShort() : m.setup_reuseOther()}
      </Button>
      {shown !== null && (
        <ReuseWindow key={turn} setup={setup} open={open} onClose={() => setOpen(false)} />
      )}
    </>
  )
}
