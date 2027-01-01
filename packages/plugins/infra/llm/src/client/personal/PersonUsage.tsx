'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import type { PersonContext } from '@qualy/ui-contract'
import { PersonalShare } from './PersonalShare.tsx'
import { usePersonUsage } from './use-person-usage.tsx'
import * as m from '#messages'

/** what somebody has used, in the column beside who they are */
export default function PersonUsage({ context }: { context: PersonContext }) {
  const { allowance, used, ask, confirmation } = usePersonUsage(context)
  if (allowance === null) return null
  return (
    <>
      <AsidePart
        name={m.usage_title()}
        tools={
          used ? (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={ask}
              {...stylex.props(linkStyles.link)}
            >
              {m.usage_reset()}
            </button>
          ) : undefined
        }
      >
        <PersonalShare share={allowance} />
      </AsidePart>
      {confirmation}
    </>
  )
}
