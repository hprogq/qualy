import type { PaperTab } from '../place.ts'
import { type PaperQuestion } from './tree.ts'
import type { PaperWork } from './use-paper.ts'
import * as m from '#messages'

export interface Kinds {
  readonly unused: readonly PaperQuestion[]
  readonly stopped: readonly PaperQuestion[]
}

/** the questions told apart by whether they are in use, and which of the lists there are is open */
export const kindsOf = ({ tree }: PaperWork): Kinds => {
  // in the order the paper reads
  const all = tree.root === undefined ? [] : tree.inside(tree.root.id)
  return {
    unused: all.filter(({ item }) => item?.status === 'draft'),
    stopped: all.filter(({ item }) => item?.status === 'voided'),
  }
}

export const tabsOf = (work: PaperWork, { unused, stopped }: Kinds) =>
  [
    {
      value: 'all' as const,
      name: m.items_structureStatusAll(),
      count: work.tree.questions.length,
    },
    ...(unused.length > 0
      ? [{ value: 'unused' as const, name: m.items_statusDraft(), count: unused.length }]
      : []),
    ...(stopped.length > 0
      ? [{ value: 'stopped' as const, name: m.items_statusVoided(), count: stopped.length }]
      : []),
    ...(work.dues.length > 0
      ? [{ value: 'due' as const, name: m.paper_due(), count: work.dues.length, due: true }]
      : []),
  ] satisfies { value: PaperTab; name: string; count: number; due?: boolean }[]
