import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import { useIsMobile } from '@qualy/ui/use-mobile'
import type { SheetPlace } from '../claims/sheet/DetailSheet.tsx'
import { useWalk, type Walked } from '../table/use-walk.ts'
import { type Opened, STAFF_ROWS } from './reads.ts'
import type { Staff } from './use-staff.ts'

/** the address with one thing open, and nothing else */
const naming = (opened: Opened | null) => ({
  person: opened?.kind === 'person' ? opened.id : '',
  duty: opened?.kind === 'duty' ? opened.id : '',
  act: opened?.kind === 'act' ? opened.id : '',
})
const same = (one: Opened | null, other: Opened | null) =>
  one?.kind === other?.kind && one?.id === other?.id

/**
 * What is open over the page, and the way from one of a list to the next.
 *
 * It is in the address, so a reload keeps it and a link carries it. Somebody
 * may be opened out of what is open already - a reviewer from the step they
 * review at - and then the way back leads there. In the hand each is a step
 * to come back from; beside the list ten looked at must not cost ten presses.
 */
export const useOpenStaff = (work: Staff) => {
  const { place, people, changes, temporary, duties } = work
  const { opened, tab } = place
  const phone = useIsMobile()
  const navigate = useNavigate()
  const update = usePageQueryUpdate()
  /** how many steps of the way back are this page's own */
  const steps = useRef(0)
  /** what each was opened from, the outermost first */
  const [trail, setTrail] = useState<readonly Opened[]>([])
  useEffect(() => {
    if (opened !== null) return
    steps.current = 0
    setTrail([])
  }, [opened])
  const paged = (
    page: { readonly page: number; readonly total: number } | undefined,
    settled: boolean,
  ) =>
    page === undefined
      ? undefined
      : { page: page.page, size: STAFF_ROWS, total: page.total, settled }
  const kind = tab === 'duties' ? 'duty' : 'person'
  const walked: Walked | null =
    tab === 'people'
      ? {
          ids: (people.data?.items ?? []).map(({ person }) => person.userId),
          paged: paged(people.data, !people.isPlaceholderData),
        }
      : tab === 'changes'
        ? {
            // somebody may have several of them, and is walked to once
            ids: [...new Set((changes.data?.items ?? []).map(({ person }) => person.userId))],
          }
        : tab === 'temporary'
          ? {
              ids: [...new Set((temporary.data?.items ?? []).map(({ person }) => person.userId))],
            }
          : tab === 'duties'
            ? {
                ids: (duties.data?.items ?? []).map(({ id }) => id),
                paged: paged(duties.data, !duties.isPlaceholderData),
              }
            : null
  const { place: seat, forget } = useWalk({
    openId: opened?.kind === kind && trail.length === 0 ? opened.id : null,
    walked,
    onOpen: (id) => update(naming({ kind, id }), { history: 'replace' }),
    onTurn: (to) => update({ page: to === 1 ? '' : String(to) }, { history: 'replace' }),
  })
  const open = useCallback(
    (next: Opened) => {
      if (same(next, opened)) return
      forget()
      if (phone) steps.current += 1
      setTrail(opened === null ? [] : [...trail, opened])
      update(naming(next), { history: phone ? 'push' : 'replace' })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phone, opened, trail, update],
  )
  const from = trail.at(-1) ?? null
  /** back to what this was opened from */
  const up = useCallback(() => {
    setTrail(trail.slice(0, -1))
    if (steps.current > 0) {
      steps.current -= 1
      void navigate(-1)
    } else update(naming(from), { history: 'replace' })
  }, [navigate, update, trail, from])
  const close = useCallback(() => {
    forget()
    const back = steps.current
    steps.current = 0
    setTrail([])
    if (back > 0) void navigate(-back)
    else update(naming(null), { history: 'replace' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, update])
  return {
    opened,
    open,
    up,
    close,
    from,
    place: seat as SheetPlace | null,
  }
}
export type StaffOpened = ReturnType<typeof useOpenStaff>
