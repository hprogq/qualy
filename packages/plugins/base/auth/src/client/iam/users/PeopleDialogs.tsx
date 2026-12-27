import { useLingering } from '@qualy/ui/use-lingering'
import { DeletePeople, StandingPeople } from './change/StandingPeople.tsx'
import { MovePeople } from './change/MovePeople.tsx'
import { RetypePeople } from './change/RetypePeople.tsx'
import type { PeopleFrame, PersonLine } from './frame.ts'
import type { Directory } from './use-directory.ts'

/** what is asked for with some people, and lets go of them once it is done */
export interface PeopleAct {
  readonly kind: 'move' | 'type' | 'off' | 'on' | 'delete'
  readonly people: readonly Pick<PersonLine, 'id' | 'displayName' | 'unit' | 'userType' | 'roles'>[]
  readonly drop?: () => void
}

/** the window for whatever is asked for with some people */
export function PeopleDialogs({
  frame,
  act,
  directory,
  onClose,
}: {
  frame: PeopleFrame
  act: PeopleAct | null
  directory: Directory
  onClose: () => void
}) {
  // what it was about stays on the window while it goes away
  const shown = useLingering(act)
  if (shown === null) return null
  const { kind, people, drop } = shown
  const open = act !== null
  const ids = people.map(({ id }) => id)
  const named = people.map(({ id, displayName }) => ({ id, name: displayName }))
  const done = () => {
    onClose()
    drop?.()
    const gone = kind === 'delete' ? ids : []
    if (gone.includes(directory.place.personId)) directory.close()
    void directory.refresh(gone)
  }
  // another window begins with nothing chosen
  const key = `${kind} ${ids.join()}`
  switch (kind) {
    case 'move':
      return <MovePeople key={key} {...{ frame, people, open, onClose }} onDone={done} />
    case 'type':
      return <RetypePeople key={key} {...{ frame, people, open, onClose }} onDone={done} />
    case 'delete':
      return <DeletePeople key={key} people={named} {...{ open, onClose }} onDone={done} />
    default:
      return (
        <StandingPeople
          key={key}
          people={named}
          to={kind === 'off' ? 'disabled' : 'active'}
          {...{ open, onClose }}
          onDone={done}
        />
      )
  }
}
