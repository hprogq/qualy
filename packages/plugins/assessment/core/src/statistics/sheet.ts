import { hundredths } from './figures.ts'

// Everybody's account as its statistics are told from it: what each question
// came to for whom, and the groups those add up through. The amounts are the
// ones the accounts themselves were worked out with (scoring/calc.ts), read
// off whatever keeps them; from here on only the limits of the groups are
// applied once more, for a round with a part of it left out.

export interface SheetGroup {
  readonly id: string
  readonly name: string
  /** where the group it is part of stands among the others; null for one at the top */
  readonly within: number | null
  /** how far down it is told, from none; null for the one group a round is held together by */
  readonly depth: number | null
  readonly cap: number | null
  readonly floor: number | null
}

/** who gives a question its claims: the people themselves, the office, or the rule alone */
export type FiledBy = 'participant' | 'office' | 'rule'

export interface SheetItem {
  readonly id: string
  readonly title: string
  readonly group: number
  readonly by: FiledBy
}

/** whom a question gave anything but nothing, and what */
export interface Given {
  readonly people: Int32Array
  readonly amounts: Float64Array
}

export interface Sheet {
  /** each after the one it is part of, as the round has them in order */
  readonly groups: readonly SheetGroup[]
  /** as they are asked, group by group */
  readonly items: readonly SheetItem[]
  /** everybody there is an account of */
  readonly people: readonly string[]
  /** by question */
  readonly given: readonly Given[]
}

/** what a round is made of, wherever it is read from */
export interface SheetFrame {
  readonly groups: readonly {
    readonly id: string
    readonly parentId: string | null
    readonly name: string
    readonly cap: string | null
    readonly floor: string | null
    readonly order: number
  }[]
  /** only the questions that are scored */
  readonly items: readonly {
    readonly id: string
    readonly title: string
    readonly groupId: string
    readonly order: number
    readonly by: FiledBy
  }[]
}

export interface SheetAccount {
  readonly id: string
  /** what each question came to, as an amount */
  readonly items: Iterable<readonly [string, string]>
}

const limit = (amount: string | null) => (amount === null ? null : hundredths(amount))

/**
 * The groups that hold any question, each after the one it is part of. The
 * one group everything stands in is what the total is, and is told as that:
 * it is there for its limits and has no place among the others.
 */
const groupsOf = ({ groups, items }: SheetFrame): readonly SheetGroup[] => {
  const known = new Set(groups.map(({ id }) => id))
  const asked = new Set(items.map(({ groupId }) => groupId))
  const under = (parent: string | null) =>
    groups
      .filter(({ parentId }) =>
        parent === null ? parentId === null || !known.has(parentId) : parentId === parent,
      )
      .toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  const holds = (id: string): boolean => asked.has(id) || under(id).some((one) => holds(one.id))
  const found: SheetGroup[] = []
  const walk = (parent: string | null, within: number | null, depth: number) => {
    const held = under(parent).filter(({ id }) => holds(id))
    // it adds up others, and asks nothing of its own
    const alone =
      parent === null &&
      held.length === 1 &&
      !asked.has(held[0]!.id) &&
      under(held[0]!.id).some(({ id }) => holds(id))
    for (const { id, name, cap, floor } of held) {
      const at = found.length
      found.push({
        id,
        name,
        within,
        depth: alone ? null : depth,
        cap: limit(cap),
        floor: limit(floor),
      })
      walk(id, at, alone ? depth : depth + 1)
    }
  }
  walk(null, null, 0)
  return found
}

export const sheetOf = (frame: SheetFrame, accounts: Iterable<SheetAccount>): Sheet => {
  const groups = groupsOf(frame)
  const place = new Map(groups.map(({ id }, at) => [id, at]))
  const items = frame.items
    .flatMap(({ groupId, order, ...item }) => {
      const group = place.get(groupId)
      return group === undefined ? [] : [{ ...item, group, order }]
    })
    .toSorted((a, b) => a.group - b.group || a.order - b.order || a.id.localeCompare(b.id))
  const column = new Map(items.map(({ id }, at) => [id, at]))
  const people: string[] = []
  const given = items.map(() => ({ people: [] as number[], amounts: [] as number[] }))
  for (const account of accounts) {
    for (const [itemId, amount] of account.items) {
      const at = column.get(itemId)
      const value = hundredths(amount)
      if (at === undefined || value === 0) continue
      given[at]!.people.push(people.length)
      given[at]!.amounts.push(value)
    }
    people.push(account.id)
  }
  return {
    groups,
    items: items.map(({ order: _order, ...item }) => item),
    people,
    given: given.map((one) => ({
      people: Int32Array.from(one.people),
      amounts: Float64Array.from(one.amounts),
    })),
  }
}
