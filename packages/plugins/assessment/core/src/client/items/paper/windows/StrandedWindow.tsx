import * as commonMessages from '@qualy/web-i18n/messages'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { UnreachablePeople } from '../../../roster/UnreachablePeople.tsx'
import { nameOf } from '../words.ts'
import * as m from '#messages'

/** the people a way of one question finds nowhere, whom no appointment helps */
export function StrandedWindow({
  open,
  batchId,
  route,
  title,
  levels,
  onClose,
}: {
  open: boolean
  batchId: string
  route: 'normal' | 'escalation'
  /** the question it is about */
  title: string
  /** the kinds of unit its steps ask for */
  levels: readonly string[]
  onClose: () => void
}) {
  return (
    <FormDialog
      open={open}
      size="medium"
      restfulFocus
      title={(route === 'normal' ? m.items_reachTitleNormal : m.items_reachTitleEscalation)()}
      description={nameOf(title)}
      onClose={onClose}
      footer={
        <Button variant="outline" onClick={onClose}>
          {commonMessages.action_close()}
        </Button>
      }
    >
      <UnreachablePeople batchId={batchId} of={{ nodeTypeIds: levels }} />
    </FormDialog>
  )
}
