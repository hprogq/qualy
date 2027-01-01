import { useWhen } from '@qualy/web-runtime/when'
import type { UseView } from '../../api.ts'
import { Share } from '../Share.tsx'
import type { Stage } from '../stage.ts'
import * as m from '#messages'

/** what the institution has used of its own */
export function Budget({ budget, stage }: { budget: UseView['budget'] | undefined; stage: Stage }) {
  const when = useWhen()
  return (
    <Share
      share={budget}
      says={
        budget?.spent === true
          ? budget.backOn === null
            ? m.budget_full()
            : m.budget_back({ day: when.day(Date.parse(budget.backOn)) })
          : stage === 'off'
            ? m.budget_off()
            : m.budget_says()
      }
    />
  )
}
