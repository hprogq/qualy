import { Ring } from '@qualy/ui/ring'
import type { StyleXStyles } from '@stylexjs/stylex'
import { type ClaimState, ringOf } from './model.ts'

/** how far a claim has got, the same drawing in every list, statement and drawer */
export function ClaimRing({
  state,
  course,
  size = 22,
  label,
  words,
  xstyle,
}: {
  state: ClaimState
  course: { readonly done: number; readonly total: number } | null
  size?: number
  /** what it says to whoever cannot see it, where nothing beside it does */
  label?: string | undefined
  /** what stands in the middle of a large one while it is under way */
  words?: string | undefined
  xstyle?: StyleXStyles
}) {
  const look = ringOf(state, course)
  return (
    <Ring
      pieces={look.pieces}
      faint={look.faint}
      mark={look.mark}
      size={size}
      label={label}
      {...(words === undefined || look.mark !== undefined || look.faint ? {} : { words })}
      {...(xstyle === undefined ? {} : { xstyle })}
    />
  )
}
