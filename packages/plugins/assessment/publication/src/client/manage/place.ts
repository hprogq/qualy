import { useCallback, useMemo } from 'react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { type AccountSort, CHECKS, type CheckKind, type ManageTab, SORTS, TABS } from './tabs.ts'

// What of its publications whoever administers a round is at: which one, which
// side of it, and whom. All of it in the address of the page.

export interface ManagePlace {
  readonly tab: ManageTab
  readonly unit: string
  readonly q: string
  readonly sort: AccountSort
  readonly only: 'moved' | 'unseen' | ''
  readonly page: number
  readonly check: CheckKind | ''
  /** which part of the settings is open; null while nobody chose one */
  readonly part: string
  /** whose page is open over this one */
  readonly person: string
}

export interface ManageAt extends ManagePlace {
  readonly go: (to: Partial<ManagePlace>) => void
  readonly turnTo: (publication: string, to?: Partial<ManagePlace>) => void
}

const oneOf = <T extends string>(all: readonly T[], one: string, other: T): T =>
  all.find((each) => each === one) ?? other

const START: ManagePlace = {
  tab: 'results',
  unit: '',
  q: '',
  sort: 'rank',
  only: '',
  page: 1,
  check: '',
  part: '',
  person: '',
}

const spelled = (to: Partial<ManagePlace>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(to).map(([key, value]) => [
      key,
      value === START[key as keyof ManagePlace] ? '' : String(value),
    ]),
  )

/** what narrows the list, or puts it in another order, begins it again */
const FROM_THE_TOP: readonly (keyof ManagePlace)[] = ['unit', 'q', 'sort', 'only']

export const pageOf = (page: string) => (/^[1-9]\d{0,6}$/.test(page) ? Number(page) : 1)

export function useManagePlace(): ManageAt {
  const [tab] = usePageQueryState('tab')
  const [unit] = usePageQueryState('unit')
  const [q] = usePageQueryState('q')
  const [sort] = usePageQueryState('sort')
  const [only] = usePageQueryState('only')
  const [page] = usePageQueryState('page')
  const [check] = usePageQueryState('check')
  const [part] = usePageQueryState('part')
  const [person] = usePageQueryState('person')
  const update = usePageQueryUpdate()
  const go = useCallback(
    (to: Partial<ManagePlace>) =>
      update(spelled({ ...(FROM_THE_TOP.some((key) => key in to) ? { page: 1 } : {}), ...to }), {
        history: 'tab' in to || (to.person !== undefined && to.person !== '') ? 'push' : 'replace',
      }),
    [update],
  )
  const turnTo = useCallback(
    (publication: string, to: Partial<ManagePlace> = {}) =>
      update({ ...spelled({ ...START, ...to }), publication }, { history: 'push' }),
    [update],
  )
  return useMemo(
    () => ({
      tab: oneOf(TABS, tab, 'results'),
      unit,
      q,
      sort: oneOf(SORTS, sort, 'rank'),
      only: only === 'moved' || only === 'unseen' ? only : '',
      page: pageOf(page),
      check: CHECKS.find((one) => one === check) ?? '',
      part,
      person,
      go,
      turnTo,
    }),
    [tab, unit, q, sort, only, page, check, part, person, go, turnTo],
  )
}
