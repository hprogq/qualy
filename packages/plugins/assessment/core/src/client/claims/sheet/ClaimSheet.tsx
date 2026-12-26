import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { DetailFace, DetailFrame, type SheetFact, type SheetPlace } from './DetailSheet.tsx'
import * as m from '#messages'

export type { SheetFact, SheetPlace } from './DetailSheet.tsx'

// One claim in its drawer, wherever it was opened from: what was filed on the
// left, the way it went on the right.

const styles = stylex.create({
  state: { fontWeight: 500 },
  stateSettled: { color: tokens.successForeground },
  stateDue: { color: tokens.warningForeground },
  stateQuiet: { color: tokens.surfaceMutedForeground },
})

const TONE = { settled: 'stateSettled', due: 'stateDue', quiet: 'stateQuiet' } as const

export interface ClaimFaceProps {
  readonly onClose: () => void
  /** the groups its question stands in and the question, outermost first */
  readonly path: string
  /** whose claims it was opened from, where it takes their place in one drawer */
  readonly up?: { readonly name: string; readonly onUp: () => void } | undefined
  readonly title: ReactNode
  readonly ring: ReactNode
  /** how it stands, in a few words */
  readonly state: string
  readonly tone: keyof typeof TONE
  /** whose it is, for a reader it is not */
  readonly whose?: ReactNode
  readonly facts: readonly SheetFact[]
  readonly place: SheetPlace | null
  readonly filed: ReactNode
  readonly trail: ReactNode
  readonly foot?: ReactNode
  readonly claimId: string
  /** what it and its two parts are called, where nobody filed it */
  readonly names?:
    | { readonly sheet: string; readonly filed: string; readonly trail: string }
    | undefined
}

/** what stands in the drawer of a claim */
export function ClaimFace({
  claimId,
  state,
  tone,
  whose,
  filed,
  trail,
  names = { sheet: m.claims_sheet(), filed: m.claims_filed(), trail: m.claims_trail() },
  ...face
}: ClaimFaceProps) {
  return (
    <DetailFace
      {...face}
      id={claimId}
      label={names.sheet}
      standing={
        <>
          <span data-testid="claim-state" {...stylex.props(styles.state, styles[TONE[tone]])}>
            {state}
          </span>
          {whose}
        </>
      }
      walk={{ previous: m.claims_previous(), next: m.claims_next() }}
      main={{ name: names.filed, content: filed }}
      aside={{ name: names.trail, content: trail }}
      footLabel="claim-acts"
    />
  )
}

export function ClaimSheet({
  open,
  rises = false,
  over = false,
  ...face
}: ClaimFaceProps & {
  open: boolean
  /** on a phone it comes from below over the list it belongs to, instead of taking the whole screen */
  rises?: boolean
  /** it was opened from a drawer that is there already, and stands over it */
  over?: boolean
}) {
  return (
    <DetailFrame
      open={open}
      onClose={face.onClose}
      rises={rises}
      over={over}
      data-testid="claim-sheet"
      data-claim={face.claimId}
    >
      <ClaimFace {...face} />
    </DetailFrame>
  )
}
