'use client'
import { Button } from '@qualy/ui/button'
import { FolioPart } from '@qualy/ui/folio'
import type { PersonContext } from '@qualy/ui-contract'
import { PersonLimits } from './PersonLimits.tsx'
import { usePersonUsage } from './use-person-usage.tsx'
import * as m from '#messages'

/** the same on a phone, which has no column beside them */
export default function PersonUsageEnd({ context }: { context: PersonContext }) {
  const { allowance, onReset, onLimit, pending, confirmation } = usePersonUsage(context)
  if (allowance === null) return null
  return (
    <>
      <FolioPart
        ruled
        last
        name={m.usage_title()}
        {...(onReset === undefined
          ? {}
          : {
              tools: (
                <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={onReset}>
                  {m.usage_reset()}
                </Button>
              ),
            })}
      >
        <PersonLimits share={allowance} pending={pending} onLimit={onLimit} />
      </FolioPart>
      {confirmation}
    </>
  )
}
