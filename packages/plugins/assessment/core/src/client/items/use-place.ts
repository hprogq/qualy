import { useMemo } from 'react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { type PaperPlace, paperPlaceOf, type PaperTab, type SetupPanel } from './place.ts'
import { addressOf } from './question-keys.ts'

// Where of the questions of a round somebody is, and the ways of moving about.

export const usePaperPlace = (): PaperPlace => {
  const [question] = usePageQueryState('question')
  const [group] = usePageQueryState('group')
  const [panel] = usePageQueryState('panel')
  const [view] = usePageQueryState('view')
  const [tab] = usePageQueryState('tab')
  return useMemo(() => {
    const said: Record<string, string> = { question, group, panel, view, tab }
    return paperPlaceOf((key) => said[key])
  }, [question, group, panel, view, tab])
}

/** with the version that was open among the versions of a question, which is said on its own page */
const NOWHERE = { question: '', group: '', panel: '', view: '', tab: '', version: '' } as const
type History = 'push' | 'replace'

/** the ways of moving about them; each says all of the address, or two writes in one breath would undo each other */
export const usePaperGo = () => {
  const update = usePageQueryUpdate()
  return useMemo(() => {
    const go =
      <Said extends unknown[]>(to: (...said: Said) => Record<string, string>) =>
      (history: History, ...said: Said) =>
        update({ ...NOWHERE, ...to(...said) }, { history })
    const all = go((tab: PaperTab) => ({ tab: tab === 'all' ? '' : tab }))
    const record = go(() => ({ view: 'record' }))
    const group = go((id: string) => ({ group: id }))
    const question = go((id: string) => ({ question: id }))
    const setup = go((id: string, panel: SetupPanel, into: string = '') => ({
      question: addressOf(id),
      group: into,
      panel,
    }))
    return {
      toAll: (tab: PaperTab = 'all', history: History = 'push') => all(history, tab),
      toRecord: (history: History = 'push') => record(history),
      toGroup: (id: string, history: History = 'push') => group(history, id),
      toQuestion: (id: string, history: History = 'push') => question(history, id),
      toSetup: (
        id: string,
        panel: SetupPanel = 'home',
        { into, history = 'push' }: { into?: string; history?: History } = {},
      ) => setup(history, id, panel, into),
    }
  }, [update])
}

export type PaperGo = ReturnType<typeof usePaperGo>
