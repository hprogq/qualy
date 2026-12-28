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
import { coverageRequestsOf } from './editor/coverage.ts'
import { asksContract, checkRead, contractRead, ownContract } from './editor/reads.ts'
import ItemSettingsPage from './ItemSettingsPage.tsx'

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
  const alerts = keyed('reviewAlerts', alertInput, (client) =>
    client.assessment.reviewAlerts(alertInput),
  )
  const reads: {
    key: readonly unknown[]
    exit: Promise<import('effect').Exit.Exit<unknown, unknown>>
  }[] = [groups, items, options, alerts]
  const question = renderRequest().url.searchParams.get('question') ?? ''
  if (namesRecord(question)) {
    const [groupExit, itemExit, optionExit] = await Promise.all([
      groups.exit,
      items.exit,
      options.exit,
    ])
    const groupResult = settle(groupExit)
    const itemResult = settle(itemExit)
    const optionResult = settle(optionExit)
    if (
      groupResult.kind === 'answer' &&
      itemResult.kind === 'answer' &&
      optionResult.kind === 'answer'
    ) {
      const item = itemResult.value.items.find((candidate) => candidate.id === question)
      if (item !== undefined) {
        const locale = renderRequest().locale
        const draft = draftOf(item, groupResult.value.groups, optionResult.value)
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
        for (const { input } of coverageRequestsOf(batchId, draft.stages))
          reads.push(
            keyed('reviewCoverage', input, (client) => client.assessment.reviewCoverage(input)),
          )
      }
    }
  }
  // A partially populated editor falsely calls an unavailable contract a
  // configuration fault. Keep its outline until all initial readings settle.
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
