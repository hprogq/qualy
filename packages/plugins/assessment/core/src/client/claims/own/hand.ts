import { createContext, useContext } from 'react'
import type { ItemDto } from '../../entry/model.ts'
import type { Claim } from '../model.ts'

/** what a row of a list may do with its claim */
export interface ClaimHand {
  readonly open: (id: string) => void
  /** gets on with the one thing that waits: answers what was asked, or opens the form */
  readonly proceed: (claim: Claim) => void
  readonly giveUp: (claim: Claim) => void
  /** begins a claim on a question */
  readonly file: (item: ItemDto) => void
  readonly busy: boolean
}

export const HandCtx = createContext<ClaimHand | null>(null)

export const useClaimHand = (): ClaimHand => {
  const hand = useContext(HandCtx)
  if (hand === null) throw new Error('a list of claims stands inside an OwnClaimHost')
  return hand
}
