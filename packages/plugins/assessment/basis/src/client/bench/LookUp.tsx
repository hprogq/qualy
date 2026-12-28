import { useState } from 'react'
import type { ReviewBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Seek } from '@qualy/web-table/seek'
import { LookedUp } from '../reading/LookedUp.tsx'
import { useClaimLookup } from '../reading/use-looking-up.ts'
import * as m from '#messages'

/** a list looked through beside a claim, beginning with what the claim is called */
export function LookUp({
  context,
  dictionary,
  onBack,
}: {
  readonly context: ReviewBasisContext
  readonly dictionary: { readonly id: string; readonly name: string; readonly rows: number }
  readonly onBack: () => void
}) {
  const [words, setWords] = useState(context.called ?? '')
  const looked = useClaimLookup(context.instanceId, dictionary.id, words)
  return context.page({
    name: dictionary.name,
    note: m.rows_many({ count: dictionary.rows }),
    onBack,
    head: <Seek whole label={m.look_find()} sought={words} onSeek={setWords} />,
    children: <LookedUp name={dictionary.name} looked={looked} />,
  })
}
