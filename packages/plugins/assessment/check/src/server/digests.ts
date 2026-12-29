import { createHash } from 'node:crypto'
import type { BasisText, ClaimAtHand, ClaimBeside } from '@qualy/plugin-assessment/plugin'
import { PROMPTS, REPEATS } from './prompts.ts'

// What a look was made at, short enough to compare. Whatever could have made
// the outcome another one is in here, the wording of the questions included.

const digestOf = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')

export interface Digests {
  readonly material: string
  readonly basis: string
  readonly words: string
  readonly beside: string
}

/** whether nothing a look was made at reads otherwise now */
export const sameDigests = (a: Digests, b: Digests): boolean =>
  a.material === b.material && a.basis === b.basis && a.words === b.words && a.beside === b.beside

export const digestsOf = (
  claim: ClaimAtHand,
  basis: readonly BasisText[],
  /** the other claims it is held against; null where the round has none of that */
  beside: readonly ClaimBeside[] | null,
): Digests => ({
  material: digestOf([
    claim.revisionId,
    claim.note,
    claim.files,
    claim.subject,
    claim.question.fields,
  ]),
  basis: digestOf([
    // the wording about other claims makes no difference to anything else
    PROMPTS.filter((prompt) => prompt !== REPEATS).map(({ id }) => id),
    claim.questionRevisionId,
    claim.range,
    claim.question,
    basis.map(({ id, version }) => [id, version]),
  ]),
  words: digestOf(claim.said),
  beside:
    beside === null
      ? ''
      : digestOf([REPEATS.id, beside.map(({ revisionId, files }) => [revisionId, files])]),
})
