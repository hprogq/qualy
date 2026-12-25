import { useEffect } from 'react'
import { useClaimHand } from '../claims/own/hand.ts'
import { fetchLayers } from '../claims/own/layers.ts'
import { OwnClaimHost } from '../claims/own/OwnClaimHost.tsx'
import { type OwnClaims, useOwnClaims } from '../claims/own/use-own-claims.ts'
import type { BatchDto } from '../phase/model.ts'

// What opens over the front page about one of the reader's claims. The page
// knows a claim only by its id, and a press on one is kept until the claims
// themselves have been read and then done.

/** what the reader meant to do with a claim of theirs */
export interface Meant {
  readonly act: 'open' | 'proceed' | 'giveUp'
  readonly id: string
}

export default function ClaimLayer({
  batch,
  among,
  meant,
  onTaken,
}: {
  batch: BatchDto
  /** the claims of the page in its order: what previous and next go through */
  among: readonly string[]
  meant: Meant | null
  /** the press has been taken up */
  onTaken: () => void
}) {
  const own = useOwnClaims(batch)
  // the reader has reached for a claim: a drawer or a form is a press away
  useEffect(fetchLayers, [])
  return (
    <OwnClaimHost own={own} among={among}>
      <Hand own={own} meant={meant} onTaken={onTaken} />
    </OwnClaimHost>
  )
}

function Hand({
  own,
  meant,
  onTaken,
}: {
  own: OwnClaims
  meant: Meant | null
  onTaken: () => void
}) {
  const hand = useClaimHand()
  const claim = meant === null ? undefined : own.byId.get(meant.id)
  useEffect(() => {
    if (meant === null || (claim === undefined && !own.fresh)) return
    onTaken()
    // one that is not there any more is opened to say so
    if (claim === undefined || meant.act === 'open') hand.open(meant.id)
    else hand[meant.act](claim)
  }, [meant, claim, own.fresh, hand, onTaken])
  return null
}
