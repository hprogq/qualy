import type { StaffRow } from './dto.ts'
import { unitWord } from './words.ts'
import * as m from '#messages'

// What somebody holds in one line: the first of their roles with where it is
// held, and how much more there is.

type Held = Pick<StaffRow['holdings'][number], 'roleName' | 'unitId' | 'unitName' | 'origin'>

export interface Posts {
  readonly role: string
  readonly unit: string
  /** the same role at how many units in all, where at more than one */
  readonly units: string | null
  readonly temporary: boolean
  /** how many other roles there are beside it */
  readonly more: string | null
  /** all of it, for a hint */
  readonly all: string
}

export const postsOf = (holdings: readonly Held[]): Posts | null => {
  const [first] = holdings
  if (first === undefined) return null
  const same = holdings.filter(
    (one) => one.roleName === first.roleName && one.origin === first.origin,
  )
  const rest = holdings.length - same.length
  return {
    role: first.roleName,
    unit: unitWord(first),
    units: same.length > 1 ? m.access_unitsMany({ count: same.length }) : null,
    temporary: first.origin === 'explicit',
    more: rest > 0 ? m.access_postsMore({ count: rest }) : null,
    all: holdings.map((one) => `${one.roleName} ${unitWord(one)}`).join(m.records_pause()),
  }
}
