import type { BasisUse } from '../../../surfaces.ts'
import type { Hints } from './hints.ts'

/** what came of each of the things the claim is judged by, by its id; nothing where nobody looked */
export const usesOf = (hints: Hints | null): ReadonlyMap<string, BasisUse> =>
  new Map<string, BasisUse>([
    ...(hints?.used ?? []).map((id) => [id, 'used'] as const),
    ...(hints?.conditions ?? []).map(({ basisId, says }) => [basisId, says] as const),
  ])
