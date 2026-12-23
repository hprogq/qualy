import { canonicalDecimal } from '@qualy/value-schema'
import type { NewScoreGroup, ScoreGroupView } from '@qualy/plugin-assessment/plugin'
import type { ItemCard } from '../item-card.ts'
import { isAmount, type Say } from './compose.ts'
import type { Group } from './language.ts'

// The groups somebody wants more of, put where they belong.
//
// A round has one outermost group and everything else within it, so a group
// said to be nowhere goes straight into that one, and in a round that has no
// groups yet the first of the list is it.

type Rows = Extract<ItemCard, { kind: 'groups' }>['groups']

const amountOf = (value: number | undefined): string | null =>
  value === undefined ? null : canonicalDecimal(String(value))

export const groupsFrom = (
  wanted: readonly Group[],
  existing: readonly ScoreGroupView[],
  say: Say,
): readonly NewScoreGroup[] => {
  const outermost = existing.find((group) => group.parentGroupId === null)
  const placeOf = ({ into }: Group, at: number): NewScoreGroup['into'] | undefined => {
    if (into === undefined) return outermost ? { id: outermost.id } : at === 0 ? null : { at: 0 }
    if (existing.some((group) => group.id === into)) return { id: into }
    const earlier = wanted.slice(0, at).findLastIndex(({ name }) => name === into)
    if (earlier >= 0) return { at: earlier }
    const [one, another] = existing.filter(({ name }) => name === into)
    return one && !another ? { id: one.id } : undefined
  }
  const groups: NewScoreGroup[] = []
  for (const [at, group] of wanted.entries()) {
    const { name, cap, floor } = group
    const into = placeOf(group, at)
    if (into === undefined) say('no-such-group', { into: group.into })
    const odd = [cap, floor].filter((value) => value !== undefined && !isAmount(value))
    if (odd.length) say('not-an-amount', { group: name, amounts: odd })
    else if (cap !== undefined && floor !== undefined && floor > cap)
      say('floor-above-cap', { group: name })
    // the same thing twice, which is how a repeated request looks
    const there =
      into && 'id' in into
        ? existing.find((one) => one.parentGroupId === into.id && one.name === name)
        : undefined
    const beside = groups.some(
      (one) => one.name === name && JSON.stringify(one.into) === JSON.stringify(into),
    )
    if (there || beside) say('already-there', { group: name, ...(there ? { id: there.id } : {}) })
    groups.push({ name, cap: amountOf(cap), floor: amountOf(floor), into: into ?? null })
  }
  return groups
}

/** the tree the new ones stand in, with no more of the old one than leads to them */
export const groupRows = (
  groups: readonly NewScoreGroup[],
  existing: readonly ScoreGroupView[],
): Rows => {
  const byId = new Map(existing.map((group) => [group.id, group]))
  const shown = new Set<string>()
  for (const { into } of groups) {
    let above = into && 'id' in into ? byId.get(into.id) : undefined
    while (above) {
      shown.add(above.id)
      above = above.parentGroupId === null ? undefined : byId.get(above.parentGroupId)
    }
  }
  const rows: Rows[number][] = []
  const canonical = (amount: string | null) => amount && (canonicalDecimal(amount) ?? amount)
  const walk = (
    parent: { readonly id: string } | { readonly at: number } | null,
    depth: number,
  ) => {
    const inside = parent && 'id' in parent ? parent.id : null
    if (parent === null || 'id' in parent)
      for (const one of existing.filter(
        (group) => group.parentGroupId === inside && shown.has(group.id),
      )) {
        const { name, cap, floor } = one
        rows.push({ name, depth, cap: canonical(cap), floor: canonical(floor), there: true })
        walk({ id: one.id }, depth + 1)
      }
    for (const [at, { name, cap, floor, into }] of groups.entries())
      if (JSON.stringify(into) === JSON.stringify(parent)) {
        rows.push({ name, depth, cap, floor, there: false })
        walk({ at }, depth + 1)
      }
  }
  walk(null, 0)
  return rows
}
