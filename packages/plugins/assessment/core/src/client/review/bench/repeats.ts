import type { HintsDto, OtherClaimDto } from '../dto.ts'
import * as m from '#messages'

// What somebody who looked at the claim before says of the person's other
// claims, one by one.

export type Repeat = HintsDto['repeats'][number]

export const repeatOf = (
  hints: { readonly repeats: readonly Repeat[] } | null,
  entryId: string,
): Repeat | undefined => hints?.repeats.find(({ claim }) => claim.entryId === entryId)

/** it is the same thing again, or another part of it: the reviewer has to look */
export const isAgain = ({ says }: Repeat): boolean => says === 'same' || says === 'stage'

export interface OtherMark {
  /** why it has to be looked at; null where it need not be */
  readonly due: string | null
  /** and what else there is to say of the two */
  readonly says: string | null
}

/** the line under another claim that says what it has to do with this one, where anything */
export const markOf = (
  { sameFile }: Pick<OtherClaimDto, 'sameFile'>,
  repeat: Repeat | undefined,
): OtherMark | null => {
  const note = repeat?.note ?? null
  const [number] = repeat?.numbers ?? []
  // what stands in both to the letter has to be looked at, whatever is thought of it
  const shared = sameFile
    ? m.bench_sameFile()
    : number !== undefined
      ? m.bench_sameNumber({ number })
      : null
  if (repeat !== undefined && isAgain(repeat))
    return { due: note ?? shared ?? m.bench_again(), says: null }
  return shared === null && note === null ? null : { due: shared, says: note }
}
