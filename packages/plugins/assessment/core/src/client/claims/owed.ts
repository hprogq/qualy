import { requiredOf } from '../../entry/required.ts'
import type { Claim } from './model.ts'
import { dueOf } from './model.ts'
import { type FilingStage, type FilingWindow, windowOf } from './own/window.ts'
import * as m from '#messages'

// What a claim that waits on its owner says for itself: what is wanted, until
// when it can be done, and what its key is called. Said the same on the page
// of claims and on the round's front page.

export interface Owed {
  readonly dueAt: number | null
  readonly note: string | null
  readonly act: string | null
}

/** what is said of an open ask, or of a claim sent back */
export const wantedWord = (claim: Claim): string | null => {
  const { supplement, refusal } = claim.entry
  if (supplement !== null) return supplement.instructions
  const said = [refusal?.reason, refusal?.comment].filter(
    (one): one is string => typeof one === 'string' && one.trim() !== '',
  )
  return said.length === 0 ? null : said.join(m.claims_reasonJoin())
}

/** what is said of a draft: what it lacks, or that nothing stands in its way but its owner */
export const draftWord = (missing: number, window: FilingWindow): string =>
  window.kind === 'over'
    ? m.claims_draftTooLate()
    : missing > 0
      ? m.claims_draftMissing({ count: missing })
      : window.kind === 'ahead'
        ? m.claims_draftReadyLater()
        : m.claims_draftReady()

export const actWord = (claim: Claim): string | null => {
  const { entry, item, state } = claim
  if (entry.supplement !== null) return m.entry_supplementAnswer()
  const writes = entry.capabilities.edit.state === 'available' && item.itemType !== 'declaration'
  if (state === 'draft') return writes ? m.entry_resume() : null
  return writes ? m.claims_revise() : null
}

export const owedOf = (claim: Claim, stages: readonly FilingStage[]): Owed => {
  if (claim.state !== 'draft')
    return { dueAt: dueOf(claim.entry), note: wantedWord(claim), act: actWord(claim) }
  const window = windowOf(stages, claim.item.id)
  const form = claim.item.currentRevision?.formConfig
  const { missing } = requiredOf(form, {
    formConfig: form,
    payload: claim.entry.currentRevision?.payload,
  })
  return {
    dueAt: window.kind === 'over' ? null : window.until,
    note: draftWord(missing.length, window),
    act: actWord(claim),
  }
}

/** the nearest end first, and what has none after them, in the order it was filed */
export const byDue = (a: { readonly dueAt: number | null }, b: { readonly dueAt: number | null }) =>
  (a.dueAt ?? Number.POSITIVE_INFINITY) - (b.dueAt ?? Number.POSITIVE_INFINITY)
