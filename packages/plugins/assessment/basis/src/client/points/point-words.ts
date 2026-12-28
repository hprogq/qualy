import type { PointKind } from './use-points.ts'
import * as m from '#messages'

export const KINDS = ['condition', 'method'] as const satisfies readonly PointKind[]

const WORDS: Readonly<Record<PointKind, () => string>> = {
  condition: m.point_condition,
  method: m.point_method,
}

export const kindWords = (kind: PointKind): string => WORDS[kind]()
