import { amountOf } from './amounts.ts'
import { WHOLE } from './audience.ts'
import type { Sheet } from './sheet.ts'

// Two makings of a round beside one another: whose results are not the same,
// what they come to in each and where that puts them.

export interface Side {
  readonly sheet: Sheet
  /** what each question came to, by who somebody is in the round */
  readonly items: ReadonlyMap<string, Readonly<Record<string, string>>>
  /** people a rule did not come to an amount for: they are on the roster and not on the sheet */
  readonly unscored?: ReadonlySet<string>
}

export interface Compared {
  readonly participantId: string
  readonly name: string
  readonly number: string | null
  readonly unit: string | null
  /** in only one of the two, not to be added up in the other, or come to something else */
  readonly kind: 'joined' | 'left' | 'unscored' | 'changed'
  readonly from: number | null
  readonly to: number | null
  readonly placeFrom: number | null
  readonly placeTo: number | null
  readonly items: readonly {
    readonly itemId: string
    readonly from: string
    readonly to: string
  }[]
}

export interface Comparison {
  /** the largest differences first */
  readonly people: readonly Compared[]
  /** how many stand higher and lower among everybody, their own result changed or not */
  readonly up: number
  readonly down: number
}

const NOTHING = '0.00'
const words = new Intl.Collator('zh-CN')

/** the level that holds everybody of a sheet */
export const topOf = (sheet: Sheet): string => sheet.levels.at(-1)?.id ?? WHOLE

export const comparisonOf = (from: Side, to: Side, ties: readonly string[]): Comparison => {
  const [was, is] = [from.sheet, to.sheet]
  const before = was.places(topOf(was), ties)
  const after = is.places(topOf(is), ties)
  const people: Compared[] = []
  let [up, down] = [0, 0]
  const told = (sheet: Sheet, at: number) => {
    const { participantId, name, number, units } = sheet.people[at]!
    return { participantId, name, number, unit: sheet.units[units[0] ?? -1]?.name ?? null }
  }
  was.people.forEach(({ participantId, total, parts }, at) => {
    const other = is.participantOf(participantId)
    const person = {
      ...told(was, at),
      from: total,
      placeFrom: before[at]! || null,
      to: null,
      placeTo: null,
      items: [],
    }
    if (other === undefined) {
      const kind = to.unscored?.has(participantId) === true ? 'unscored' : 'left'
      people.push({ ...person, kind })
      return
    }
    const now = is.people[other]!
    const place = after[other]! || null
    if (person.placeFrom !== null && place !== null) {
      if (place < person.placeFrom) up += 1
      if (place > person.placeFrom) down += 1
    }
    const [had, has] = [from.items.get(participantId) ?? {}, to.items.get(participantId) ?? {}]
    const items = [...new Set([...Object.keys(has), ...Object.keys(had)])].flatMap((itemId) => {
      const [a, b] = [had[itemId] ?? NOTHING, has[itemId] ?? NOTHING]
      return a === b ? [] : [{ itemId, from: a, to: b }]
    })
    const same = total === now.total && parts.every((part, column) => part === now.parts[column])
    if (same && items.length === 0) return
    people.push({
      ...person,
      ...told(is, other),
      kind: 'changed',
      to: now.total,
      placeTo: place,
      items,
    })
  })
  is.people.forEach(({ participantId, total }, at) => {
    if (was.participantOf(participantId) !== undefined) return
    people.push({
      ...told(is, at),
      kind: from.unscored?.has(participantId) === true ? 'unscored' : 'joined',
      from: null,
      placeFrom: null,
      to: total,
      placeTo: after[at]! || null,
      items: [],
    })
  })
  const size = ({ from: a, to: b }: Compared) => Math.abs((b ?? 0) - (a ?? 0))
  return {
    people: people.sort(
      (a, b) =>
        size(b) - size(a) ||
        (a.placeTo ?? a.placeFrom ?? 0) - (b.placeTo ?? b.placeFrom ?? 0) ||
        words.compare(a.name, b.name) ||
        (a.participantId < b.participantId ? -1 : 1),
    ),
    up,
    down,
  }
}

/** what of the paper somebody is scored by is not the same in two makings of a round */
export interface RuleChange {
  readonly kind:
    | 'item-added'
    | 'item-removed'
    | 'item-moved'
    | 'item-rescored'
    | 'group-added'
    | 'group-removed'
    | 'group-limited'
    | 'group-moved'
  readonly name: string
  /** the limits as they were and are, where it is about them */
  readonly from: string | null
  readonly to: string | null
}

interface Paper {
  readonly groups: readonly {
    readonly id: string
    readonly parentId: string | null
    readonly name: string
    readonly cap: string | null
    readonly floor: string | null
  }[]
  readonly items: readonly {
    readonly id: string
    readonly title: string
    readonly status: string
    readonly groupId: string
    readonly planHash: string
  }[]
}

/** what a group is held to, as amounts are written: a limit is kept to more places than it is set to */
const limitsOf = ({
  cap,
  floor,
}: {
  readonly cap: string | null
  readonly floor: string | null
}) => {
  const said = (limit: string | null) => (limit === null ? null : amountOf(Number(limit) * 100))
  return { cap: said(cap), floor: said(floor) }
}

export const ruleChangesOf = (from: Paper, to: Paper): readonly RuleChange[] => {
  const changes: RuleChange[] = []
  const groupName = ({ groups }: Paper, id: string | null) =>
    groups.find((group) => group.id === id)?.name ?? null
  const asked = ({ items }: Paper) =>
    new Map(items.filter(({ status }) => status === 'active').map((item) => [item.id, item]))
  const [had, has] = [asked(from), asked(to)]
  for (const [id, item] of has) {
    const before = had.get(id)
    if (before === undefined) {
      changes.push({ kind: 'item-added', name: item.title, from: null, to: null })
      continue
    }
    if (before.groupId !== item.groupId) {
      changes.push({
        kind: 'item-moved',
        name: item.title,
        from: groupName(from, before.groupId),
        to: groupName(to, item.groupId),
      })
    }
    if (before.planHash !== item.planHash) {
      changes.push({ kind: 'item-rescored', name: item.title, from: null, to: null })
    }
  }
  for (const [id, item] of had) {
    if (!has.has(id)) changes.push({ kind: 'item-removed', name: item.title, from: null, to: null })
  }
  const groups = new Map(from.groups.map((group) => [group.id, group]))
  for (const group of to.groups) {
    const before = groups.get(group.id)
    groups.delete(group.id)
    if (before === undefined) {
      const { cap } = limitsOf(group)
      changes.push({ kind: 'group-added', name: group.name, from: null, to: cap })
      continue
    }
    const [had, has] = [limitsOf(before), limitsOf(group)]
    if (had.cap !== has.cap || had.floor !== has.floor) {
      // both may have moved; the ceiling is what people notice
      const about = had.cap === has.cap ? 'floor' : 'cap'
      changes.push({
        kind: 'group-limited',
        name: group.name,
        from: had[about],
        to: has[about],
      })
    }
    if (before.parentId !== group.parentId) {
      changes.push({
        kind: 'group-moved',
        name: group.name,
        from: groupName(from, before.parentId),
        to: groupName(to, group.parentId),
      })
    }
  }
  for (const group of groups.values()) {
    const { cap } = limitsOf(group)
    changes.push({ kind: 'group-removed', name: group.name, from: cap, to: null })
  }
  return changes
}
