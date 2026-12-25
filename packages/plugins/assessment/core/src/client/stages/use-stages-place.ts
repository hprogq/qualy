import { useRef } from 'react'
import { useNavigate } from 'react-router'
import { usePageQueryState } from '@qualy/web-runtime'
import type { Stage } from './plan.ts'

/** what the address says where the record of changes is open */
export const CHANGES = 'changes'

/** which part of the page is open, by its address: all of the stages, one of them, or what was changed */
export const useStagesPlace = (stages: readonly Stage[]) => {
  const navigate = useNavigate()
  const [asked, push] = usePageQueryState('stage', '', { history: 'push' })
  const [, replace] = usePageQueryState('stage', '')
  /** whether it was opened from here, so that going back leads to where it was opened from */
  const opened = useRef(false)
  const at = asked === CHANGES || stages.some(({ id }) => id === asked) ? asked : ''
  return {
    at,
    /** the stage that is open, and where it stands in the plan */
    index: stages.findIndex(({ id }) => id === at),
    go: (next: string) => {
      opened.current = true
      push(next)
    },
    /** out of what is open, as a sheet that came up over the page goes down again */
    shut: () => {
      if (opened.current) {
        opened.current = false
        void navigate(-1)
      } else replace('')
    },
    /** the stage that was open is no more */
    leave: () => replace(''),
  }
}

export type StagesPlace = ReturnType<typeof useStagesPlace>
