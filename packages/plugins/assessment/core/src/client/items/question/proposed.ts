import { useMemo } from 'react'
import { useLocale } from '@qualy/web-i18n'
import type { ProposedQuestion, QuestionProposal } from '../../../surfaces.ts'
import type { EntryChannel, ItemDto } from '../../entry/model.ts'
import type { Composition } from '../compositions.ts'
import { problemsOf } from '../editor/draft/checks.ts'
import { draftOf, withOwnDeterminations } from '../editor/draft/reading.ts'
import type { Draft } from '../editor/draft/shape.ts'
import { configOf, itemTypeOf } from '../editor/draft/writing.ts'
import type { ItemOptions } from '../options.ts'
import type { Previewed } from '../preview/previewed.ts'
import { useContract } from '../use-contract.ts'

// A question the round does not have yet, as the pages of a question read
// one. There is nothing of it on the server, so nothing is asked about it by
// name: what it says of itself is all there is.

const NOTHING_HELD = {}

/** as one of the round, for the words a question is told in */
export const itemProposed = (
  batchId: string,
  { id, question: { config, ...plain } }: ProposedQuestion,
): ItemDto => ({
  ...plain,
  id,
  batchId,
  sortOrder: 0,
  status: 'draft',
  voidReason: null,
  createdAt: '',
  currentRevision: {
    ...config,
    id,
    revisionNo: 0,
    entryChannels: config.entryChannels as readonly EntryChannel[],
    displayConfig: config.displayConfig ?? null,
    reason: null,
    createdAt: '',
  },
})

/** in the pen: all of its determinations are still to be made */
const draftFrom = (
  batchId: string,
  proposed: ProposedQuestion,
  groups: readonly { id: string }[],
  options: ItemOptions,
): Draft =>
  withOwnDeterminations(draftOf(itemProposed(batchId, proposed), groups, options), new Set())

/** as it is read, and what trying to save it would find */
export const useProposedReading = ({
  batchId,
  proposed,
  groups,
  options,
}: {
  batchId: string
  proposed: ProposedQuestion
  groups: readonly { id: string }[]
  options: ItemOptions
}): Previewed => {
  const locale = useLocale()
  const { question, id } = proposed
  const draft = useMemo(
    () => draftFrom(batchId, proposed, groups, options),
    // whoever brings it says anew that it is busy, and nothing else of it is another
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batchId, id, question, groups, options],
  )
  const { contract, state, failed } = useContract(batchId, draft, null)
  return useMemo(
    () => ({
      batchId,
      item: null,
      draft,
      contract,
      contractState: state,
      config: configOf(draft, null, contract, locale),
      itemType: itemTypeOf(draft, null),
      problems: problemsOf({ draft, options, contract, contractRefused: failed, locale }),
      parts: NOTHING_HELD,
    }),
    // how far the contract has got is a word, and made anew each time it is asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batchId, draft, contract, state.kind, failed, options, locale],
  )
}

/** on the pages it is set up on: filled in, and nobody's work there until something is written */
export const composedFrom = (
  batchId: string,
  proposed: ProposedQuestion,
  blank: Draft,
  groups: readonly { id: string }[],
  options: ItemOptions,
): Composition => {
  const draft = draftFrom(batchId, proposed, groups, options)
  const by: QuestionProposal = {
    title: proposed.tag,
    revisionId: null,
    question: proposed.question,
    makes: proposed,
    onEnd: (how, itemId) => {
      if (how === 'applied' && itemId !== undefined) proposed.onSaved(itemId)
      else if (how === 'declined') proposed.onLeave()
    },
  }
  return { draft, base: null, opening: blank, proposed: { by, draft } }
}
