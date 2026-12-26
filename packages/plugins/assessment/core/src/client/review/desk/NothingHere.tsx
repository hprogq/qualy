import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Nothing, type NothingState } from '@qualy/ui/nothing'
import * as m from '#messages'

/** a list with nothing in it: that it is so, what comes next, and the one thing to do about it */
export function NothingHere({
  title,
  says,
  state,
  told = state,
  icon,
  onClear,
  children,
}: {
  title: string
  says?: string | undefined
  /** which kind of nothing this is */
  state: NothingState
  /** the same more closely, for whoever looks it up in the page */
  told?: string
  /** what is listed here, as the rail draws it */
  icon?: LucideIcon | undefined
  /** where it was narrowed to nothing: how it is widened again */
  onClear?: (() => void) | undefined
  children?: ReactNode
}) {
  return (
    <Nothing
      data-testid="desk-empty"
      data-empty={told}
      state={state}
      icon={icon}
      title={title}
      says={says}
    >
      {state === 'narrowed' && onClear !== undefined ? (
        <Button variant="outline" onClick={onClear}>
          {m.queue_clear()}
        </Button>
      ) : (
        children
      )}
    </Nothing>
  )
}
