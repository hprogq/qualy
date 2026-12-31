import { toast } from '@qualy/ui/toast'
import { updateAssistant } from '@qualy/web-runtime'
import * as m from '#messages'

/** puts the panel away, whichever form it has */
export const close = () => updateAssistant({ open: false })
/** nothing came of what somebody pressed, and the same press may do better later */
export const fail = () => toast.error(m.tryLater())
