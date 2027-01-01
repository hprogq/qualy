'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import type { PersonContext } from '@qualy/ui-contract'
import { PersonLimits } from './PersonLimits.tsx'
import { usePersonUsage } from './use-person-usage.tsx'
import * as m from '#messages'

/** what somebody has used, in the column beside who they are */
export default function PersonUsage({ context }: { context: PersonContext }) {
  const { allowance, onReset, onLimit, pending, confirmation } = usePersonUsage(context)
  if (allowance === null) return null
  return (
    <>
      <AsidePart
        name={m.usage_title()}
        {...(onReset === undefined
          ? {}
          : {
              tools: (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={onReset}
                  {...stylex.props(linkStyles.link)}
                >
                  {m.usage_reset()}
                </button>
              ),
            })}
      >
        <PersonLimits share={allowance} pending={pending} onLimit={onLimit} />
      </AsidePart>
      {confirmation}
    </>
  )
}
