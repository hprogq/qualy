'use client'
import { Button } from '@qualy/ui/button'
import { FolioPart } from '@qualy/ui/folio'
import type { PersonContext } from '@qualy/ui-contract'
import { PersonalShare } from './PersonalShare.tsx'
import { usePersonUsage } from './use-person-usage.tsx'
import * as m from '#messages'

/** the same on a phone, which has no column beside them */
export default function PersonUsageEnd({ context }: { context: PersonContext }) {
  const { allowance, used, ask, confirmation } = usePersonUsage(context)
  if (allowance === null) return null
  return (
    <>
      <FolioPart
        ruled
        last
        name={m.usage_title()}
        tools={
          used && (
            <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={ask}>
              {m.usage_reset()}
            </Button>
          )
        }
      >
        <PersonalShare share={allowance} />
      </FolioPart>
      {confirmation}
    </>
  )
}
