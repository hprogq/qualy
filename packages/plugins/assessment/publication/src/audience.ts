// What a publication shows of whom, and to whom.
//
// Everybody always sees their own result, whole. Two things are decided on
// top of that, each by itself: whether people see where they stand among the
// others, and whether they see the others' results. Both can be widened or
// narrowed while it is open: it changes who reads what, never what was
// published.

/** how far the others are listed: not at all, or with this much beside their names */
export const OTHERS = ['none', 'total', 'groups', 'items'] as const
export type Others = (typeof OTHERS)[number]

export const ORDERS = ['rank', 'number', 'name'] as const
export type ListOrder = (typeof ORDERS)[number]

/** the level that is everybody, where no one unit has them all in it */
export const WHOLE = 'round'

export interface Audience {
  readonly others: Others
  /** at the level of questions, the ones shown one by one; the rest are only in the sums */
  readonly items: readonly string[]
  /** a kind of unit: people see the others of their own unit of that kind; null is everybody */
  readonly within: string | null
  /** what the list is in the order of, until its reader asks for another */
  readonly order: ListOrder
  /** people are told by their numbers too, and not by their names alone */
  readonly numbers: boolean
  /** the kinds of unit people are told their place in; none where places are kept to oneself */
  readonly ranks: readonly string[]
  /** groups at any depth, compared in turn where totals are equal; whoever is equal there too shares the place */
  readonly ties: readonly string[]
}

interface Frame {
  readonly groups: readonly { readonly id: string }[]
  readonly items: readonly {
    readonly id: string
    readonly status: string
    readonly channels: readonly string[]
  }[]
  readonly unitTypes: readonly { readonly id: string }[]
}

/**
 * What a new publication starts from: people see only themselves. Were others
 * opened down to their questions, it would be the ones people file themselves,
 * and not what the office recorded about them.
 */
export const defaultAudience = ({ items }: Frame): Audience => ({
  others: 'none',
  items: items
    .filter(({ status, channels }) => status === 'active' && channels.includes('participant'))
    .map(({ id }) => id),
  within: null,
  order: 'name',
  numbers: false,
  ranks: [],
  ties: [],
})

/** the same decisions over another making of the round, where some of it may be gone */
export const audienceOver = (audience: Audience, frame: Frame): Audience => {
  const has = (list: readonly { readonly id: string }[]) => {
    const ids = new Set(list.map(({ id }) => id))
    return (id: string) => ids.has(id)
  }
  const unit = has(frame.unitTypes)
  return ordered({
    ...audience,
    items: audience.items.filter(has(frame.items)),
    ties: audience.ties.filter(has(frame.groups)),
    within: audience.within !== null && unit(audience.within) ? audience.within : null,
    ranks: audience.ranks.filter((level) => level === WHOLE || unit(level)),
  })
}

/** a list cannot be in an order nobody is told */
export const ordered = <A extends Pick<Audience, 'order' | 'ranks' | 'numbers'>>(audience: A): A =>
  (audience.order === 'rank' && audience.ranks.length === 0) ||
  (audience.order === 'number' && !audience.numbers)
    ? { ...audience, order: audience.numbers ? 'number' : 'name' }
    : audience

/** whether every part of it names something of this publication, once, and its order can be kept */
export const audienceFits = (audience: Audience, frame: Frame): boolean => {
  const over = audienceOver(audience, frame)
  const once = (list: readonly string[]) => new Set(list).size === list.length
  return (
    over.items.length === audience.items.length &&
    over.ties.length === audience.ties.length &&
    over.ranks.length === audience.ranks.length &&
    once(audience.items) &&
    once(audience.ties) &&
    once(audience.ranks) &&
    over.within === audience.within &&
    over.order === audience.order
  )
}
