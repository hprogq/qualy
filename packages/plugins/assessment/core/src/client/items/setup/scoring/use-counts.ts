import { useRef } from 'react'
import type { Draft } from '../../editor/draft/shape.ts'
import type { Setup } from '../setup.ts'
import * as m from '#messages'

/** a whole number as it is kept, or what one starts from */
const wholeOf = (typed: string, otherwise: number): number => {
  const value = Number(typed)
  return typed.trim() !== '' && Number.isInteger(value) && value > 0 ? value : otherwise
}

/** the settings of it, for a desk and for the hand */
export const useCounts = ({ question }: Pick<Setup, 'question'>) => {
  const { draft, patch } = question
  const limited = draft.maxEntries.trim() !== ''
  const most = wholeOf(draft.maxEntries, 1)
  // the number is still there when the limit comes back
  const before = useRef(most)
  if (limited) before.current = most
  return {
    limited,
    most,
    top: wholeOf(draft.topN, 2),
    folding: draft.folding,
    setLimited: (next: boolean) => patch({ maxEntries: next ? String(before.current) : '' }),
    setMost: (next: number) => patch({ maxEntries: String(next) }),
    setTop: (next: number) => patch({ topN: String(next) }),
    setFolding: (next: Draft['folding']) => patch({ folding: next }),
  }
}

export const foldingNames = (): readonly { value: Draft['folding']; name: string }[] => [
  { value: 'sum', name: m.items_foldingSum() },
  { value: 'max', name: m.items_foldingMax() },
  { value: 'top-n', name: m.setup_foldingTop() },
]
