import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import type { Bench } from './bench.ts'
import { PublishKey, SaveKey } from './DraftKeys.tsx'
import { bench as at } from '@qualy/ui/theme/bench.stylex'
import type { Verdict } from './draft-standing.ts'
import { VerdictLine } from './WorkHead.tsx'
import * as m from '#messages'

// How the draft stands and the ways it goes on, at the far end of the head of
// everything that is written on.

const styles = stylex.create({
  // only where the try has no place of its own beside the work
  try: { display: { default: 'none', [at.noSide]: 'inline-flex' }, height: 34 },
})

export interface DraftEnd {
  readonly saving: boolean
  /** saving waits: the draft moved under what is written here, or is gone */
  readonly saveShut: boolean
  readonly onSave: () => void
  /** what stands in the way of publishing, in words; null where nothing does */
  readonly publishStops: string | null
  readonly onPublish: () => void
  readonly menu: ReactNode
  readonly onVerdict: (about: NonNullable<Verdict['about']>) => void
  readonly onTrial: () => void
}

export function TrialKey({ onOpen }: { readonly onOpen: () => void }) {
  return (
    <Button
      variant="outline"
      data-testid="formula-trial-open"
      onClick={onOpen}
      className={stylex.props(styles.try).className}
    >
      {m.editor_tryTitle()}
    </Button>
  )
}

export function DraftEnds({ bench, end }: { readonly bench: Bench; readonly end: DraftEnd }) {
  return (
    <>
      <VerdictLine verdict={bench.standing.verdict} onGo={end.onVerdict} />
      {end.menu}
      <TrialKey onOpen={end.onTrial} />
      {bench.draft.dirty && !bench.archived && (
        <SaveKey saving={end.saving} shut={end.saveShut} onSave={end.onSave} />
      )}
      {!bench.archived && <PublishKey stops={end.publishStops} onPublish={end.onPublish} />}
    </>
  )
}
