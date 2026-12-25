import type { Decided } from './decided.ts'

type Tone = Decided | 'here' | 'ahead'

/** the pieces of a run of `total`, the one at `at` on the desk */
export const runPieces = (
  handled: readonly Decided[],
  at: number,
  total: number,
  room: number,
): readonly Tone[] => {
  const count = Math.min(total, room)
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor((index * total) / count)
    const to = Math.floor(((index + 1) * total) / count) - 1
    if (at >= from && at <= to) return 'here'
    return handled[from] ?? 'ahead'
  })
}
