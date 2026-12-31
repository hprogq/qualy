import { Suspense, useMemo } from 'react'
import { SideSheet } from '@qualy/ui/sheets'
import { useLingering } from '@qualy/ui/use-lingering'
import type { ItemDto } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import { PreviewRise, PreviewSheet } from '../preview/layers.ts'
import type { PreviewDesk } from '../preview/use-preview.ts'
import { itemKey } from '../question-keys.ts'
import { placementOf } from '../structure.ts'
import { useReading } from './use-reading.ts'
import * as m from '#messages'

/** a saved question tried out beside its own page, or from below in the hand */
export function QuestionPreview({
  work,
  item,
  options,
  desk,
  hand = false,
}: {
  work: PaperWork
  item: ItemDto
  options: ItemOptions
  desk: PreviewDesk
  hand?: boolean
}) {
  const { batchId, groups, items, tree, batch } = work
  const question = useReading({ batchId, item, groups, options })
  const rootId = tree.root?.id ?? null
  const placement = useMemo(
    () => placementOf(groups, items, item.scoreGroupId, rootId),
    [groups, items, item.scoreGroupId, rootId],
  )
  const given = {
    question,
    under: itemKey(item.id),
    materialRange: batch.materialRange,
    placement,
  }
  // it is put away with what is in it, and not empty
  const lasting = useLingering(desk.open === true ? true : null)
  if (hand)
    return lasting === null ? null : (
      <Suspense fallback={null}>
        <PreviewRise given={given} desk={desk} open={desk.open === true} />
      </Suspense>
    )
  const roomy = desk.open === undefined
  return (
    // the sheet has its place before what stands on it is here
    <Suspense
      fallback={
        <SideSheet label={m.preview_title()} roomy={roomy}>
          {null}
        </SideSheet>
      }
    >
      <PreviewSheet given={given} desk={desk} roomy={roomy} />
    </Suspense>
  )
}
