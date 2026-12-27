import { lazy } from 'react'
import { titleOf } from '../claims/words.ts'
import type { ClaimDto } from './use-round-claims.ts'
import * as m from '#messages'

// What may be done with claims from here, whether with one of them or with
// many: sent back to be put right, looked at again, determined anew, or taken
// away as a file. Each is asked about before it is done.

/** a claim something is about to be done to: whose, which, and how it stands */
export interface Subject {
  readonly entryId: string
  /** whose it is and what it says, on one line */
  readonly says: string
  /** it was concluded, one way or the other, or is out for review */
  readonly stands: 'passed' | 'refused' | 'review'
}

export type Deed =
  /** `others` of the claims somebody took cannot have it done to them */
  | { readonly kind: 'return' | 'reopen'; readonly on: readonly Subject[]; readonly others: number }
  /** only these rows of the list, or as many of it as is chosen in the dialog */
  | { readonly kind: 'export'; readonly picked: readonly string[] }

export const subjectOf = (claim: ClaimDto): Subject => ({
  entryId: claim.entryId,
  says: [claim.participantName, claim.unitName, titleOf(claim.name, claim.itemTitle)]
    .filter((one) => one !== null && one !== '')
    .join(m.records_comma()),
  stands: claim.state === 'settled' ? 'passed' : claim.state === 'refused' ? 'refused' : 'review',
})

const available = (claim: ClaimDto, act: 'returnForRevision' | 'reopen') =>
  claim.corrections[act].state === 'available'

export const returnable = (claims: readonly ClaimDto[]) =>
  claims.filter((claim) => available(claim, 'returnForRevision'))
export const reopenable = (claims: readonly ClaimDto[]) =>
  claims.filter((claim) => available(claim, 'reopen'))

export const deedOn = (kind: 'return' | 'reopen', claims: readonly ClaimDto[]): Deed => {
  const on = (kind === 'return' ? returnable : reopenable)(claims)
  return { kind, on: on.map(subjectOf), others: claims.length - on.length }
}

const load = {
  open: () => import('./OpenClaim.tsx'),
  send: () => import('./SendDialog.tsx'),
  anew: () => import('./AnewDialog.tsx'),
  take: () => import('./ExportDialog.tsx'),
}
export const OpenClaim = lazy(() => load.open().then((one) => ({ default: one.OpenClaim })))
export const SendDialog = lazy(() => load.send().then((one) => ({ default: one.SendDialog })))
export const AnewDialog = lazy(() => load.anew().then((one) => ({ default: one.AnewDialog })))
export const ExportDialog = lazy(() => load.take().then((one) => ({ default: one.ExportDialog })))

/** brings what opens over the page before anybody asks for it; settled with the drawer */
export const fetchLayers = () => {
  const { open, ...others } = load
  for (const one of Object.values(others)) one().catch(() => {})
  return open()
}
