import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { updateAssistant } from '@qualy/web-runtime'
import * as m from '#messages'

export const fail = () => toast.error(m.failed())
export const close = () => updateAssistant({ open: false })

export const icon = (label: string, node: ReactNode, click: () => void, disabled = false) => (
  <Button
    type="button"
    size="icon-sm"
    variant="ghost"
    title={label}
    aria-label={label}
    onClick={click}
    disabled={disabled}
  >
    {node}
  </Button>
)
