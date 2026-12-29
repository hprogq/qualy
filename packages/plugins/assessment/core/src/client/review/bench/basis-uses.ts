import type { BasisFinding } from '../../../surfaces.ts'
import type { Hints } from './hints.ts'

/** what came of each of the things the claim is judged by, by its id; nothing where nobody looked */
export const foundOf = (hints: Hints | null): ReadonlyMap<string, BasisFinding> =>
  new Map<string, BasisFinding>([
    ...(hints?.used ?? []).map((id) => [id, { use: 'used', note: '' }] as const),
    ...(hints?.conditions ?? []).map(
      ({ basisId, says, note }) => [basisId, { use: says, note }] as const,
    ),
  ])
