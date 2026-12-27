import { toast } from '@qualy/ui/toast'
import { ChangeDialog, Effects } from './ChangeDialog.tsx'
import { type Named, useChange } from './use-change.ts'
import * as m from '#messages'

interface Asked {
  readonly people: readonly Named[]
  readonly open: boolean
  readonly onDone: () => void
  readonly onClose: () => void
}

/** takes people out of service, or puts them back in it */
export function StandingPeople({
  people,
  to,
  open,
  onDone,
  onClose,
}: Asked & { to: 'active' | 'disabled' }) {
  const change = useChange({
    people,
    change: { kind: 'status', status: to },
    onDone: (count) => {
      toast.success(to === 'disabled' ? m.off_done({ count }) : m.on_done({ count }))
      onDone()
    },
  })
  const one = people.length === 1 ? people[0] : undefined
  return (
    <ChangeDialog
      open={open}
      title={
        to === 'disabled'
          ? one === undefined
            ? m.off_title({ count: people.length })
            : m.off_titleOne({ name: one.name })
          : one === undefined
            ? m.on_title({ count: people.length })
            : m.on_titleOne({ name: one.name })
      }
      description={to === 'disabled' ? m.off_says() : m.on_says()}
      act={to === 'disabled' ? m.people_disable() : m.people_enable()}
      change={change}
      people={people.length}
      onClose={onClose}
    >
      <Effects change={change} />
    </ChangeDialog>
  )
}

/** removes people for good */
export function DeletePeople({ people, open, onDone, onClose }: Asked) {
  const change = useChange({
    people,
    change: { kind: 'delete' },
    onDone: (count) => {
      toast.success(m.delete_done({ count }))
      onDone()
    },
  })
  const one = people.length === 1 ? people[0] : undefined
  return (
    <ChangeDialog
      danger
      open={open}
      title={
        one === undefined
          ? m.delete_title({ count: people.length })
          : m.delete_titleOne({ name: one.name })
      }
      description={m.delete_says()}
      act={m.people_delete()}
      change={change}
      people={people.length}
      onClose={onClose}
    >
      <Effects change={change} />
    </ChangeDialog>
  )
}
