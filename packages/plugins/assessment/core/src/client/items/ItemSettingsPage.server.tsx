import { Suspense } from 'react'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf, ended, settle, within } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { assessmentApi } from '../api.ts'
import { batchIdOf, keyed, namesRecord } from '../batch/batch-reads.server.ts'
import {
  calculatorEditorSlot,
  calculatorSummarySlot,
  questionBasisSlot,
  questionMakingSlot,
  questionReviewSlot,
} from '../../surfaces.ts'
import { draftOf } from './editor/draft/reading.ts'
import type { Contract } from './editor/draft/shape.ts'
import { asksContract, checkRead, contractRead, ownContract } from './editor/reads.ts'
import ItemSettingsPage from './ItemSettingsPage.tsx'
import { paperPlaceOf } from './place.ts'

// Going from the paper to a question and back asks the server nothing, so what
// either of them draws from its slots comes with the page: a part that had to
// be asked for would arrive a moment after the row it stands in.
const DRAWN = [
  questionMakingSlot,
  calculatorSummarySlot,
  calculatorEditorSlot,
  questionReviewSlot,
  questionBasisSlot,
]

export const prefetch: SurfacePrefetch = async ({ manifest }) => ({
  slotReferences: DRAWN.flatMap((slot) =>
    (manifest.slots[slot.key] ?? []).map(({ id }) => ({
      kind: 'slot' as const,
      slot: slot.key,
      id,
    })),
  ),
})

async function prepare(params: Readonly<Record<string, string | undefined>>) {
  const batchId = batchIdOf(params)
  if (batchId === undefined) return null
  const batch = { params: { batchId } }
  const groups = keyed('listScoreGroups', batch, (client) =>
    client.assessment.listScoreGroups(batch),
  )
  const items = keyed('listItems', batch, (client) => client.assessment.listItems(batch))
  const options = keyed('itemOptions', batch, (client) => client.assessment.itemOptions(batch))
  const alertInput = { ...batch, query: {} }
  const reads: {
    key: readonly unknown[]
    exit: Promise<import('effect').Exit.Exit<unknown, unknown>>
  }[] = [
    groups,
    items,
    options,
    // how each question stands and what waits for somebody is in the first
    // lines drawn as well, beside what the questions themselves say
    keyed('getQuestionsStanding', batch, (client) => client.assessment.getQuestionsStanding(batch)),
    keyed('listVacancies', batch, (client) => client.assessment.listVacancies(batch)),
    keyed('reviewAlerts', alertInput, (client) => client.assessment.reviewAlerts(alertInput)),
  ]
  const { url, locale } = renderRequest()
  const place = paperPlaceOf((key) => url.searchParams.get(key))
  const opened =
    place.view === 'question' ? place.itemId : place.view === 'setup' ? place.question : ''
  if (namesRecord(opened)) {
    const [groupsRead, itemsRead, optionsRead] = [
      settle(await groups.exit),
      settle(await items.exit),
      settle(await options.exit),
    ]
    const item =
      itemsRead.kind === 'answer'
        ? itemsRead.value.items.find(({ id }) => id === opened)
        : undefined
    if (item !== undefined && groupsRead.kind === 'answer' && optionsRead.kind === 'answer') {
      const draft = draftOf(item, groupsRead.value.groups, optionsRead.value)
      let contract: Contract | null = ownContract(draft.scoring)
      if (asksContract(draft)) {
        const read = contractRead(batchId, draft, item, locale)
        const key = read.keyOf(read.form)
        const exit = readApiExit(
          assessmentApi,
          (client) => client.assessment.previewScoring({ ...batch, payload: read.payload }),
          { key },
        )
        reads.push({ key, exit })
        const answer = settle(await exit)
        if (answer.kind === 'answer') contract = answer.value as Contract
      }
      // only where it is set up is it read over the way a save would be
      if (place.view === 'setup') {
        const read = checkRead(batchId, draft, item, contract, locale)
        const key = read.keyOf(read.saying)
        reads.push({
          key,
          exit: readApiExit(
            assessmentApi,
            (client) => client.assessment.checkItem({ ...batch, payload: read.payload }),
            { key },
          ),
        })
      }
    }
  }
  // A page with some of its answers calls what it could not read a fault of
  // the question's. Keep its outline until all first readings settle.
  await ended(reads)
  return answersOf(reads)
}

async function Ready({ prepared }: { prepared: ReturnType<typeof prepare> }) {
  const handed = await prepared
  return handed === null ? (
    <ItemSettingsPage />
  ) : (
    <QueryHydration {...handed}>
      <ItemSettingsPage />
    </QueryHydration>
  )
}

export default async function ItemSettings({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const prepared = prepare(params)
  const first = await within(prepared)
  if (first !== undefined)
    return first === null ? (
      <ItemSettingsPage />
    ) : (
      <QueryHydration {...first}>
        <ItemSettingsPage />
      </QueryHydration>
    )
  return (
    <Suspense fallback={<ItemSettingsPage />}>
      <Ready prepared={prepared} />
    </Suspense>
  )
}
