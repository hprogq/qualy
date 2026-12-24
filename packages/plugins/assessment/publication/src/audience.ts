// What a publication shows of whom, and to whom.
//
// Everybody always sees their own result, whole. What they see of the others
// is decided per publication and can be widened or narrowed while it is open:
// it changes who reads what, never what was published.

export type Shown = 'none' | 'total' | 'groups' | 'items'

export interface Audience {
  /** how far others' results are opened: not at all, or down to this level */
  readonly others: Shown
  /** at the level of questions, the ones shown one by one; the rest are only in the sums */
  readonly items: readonly string[]
  /** a kind of unit: people see the others of their own unit of that kind; null is everybody */
  readonly within: string | null
  readonly ranks: boolean
  /** a kind of unit ranks are counted within; null is the whole round */
  readonly rankWithin: string | null
  /** groups compared in turn where totals are equal; whoever is equal there too shares the place */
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
  ranks: false,
  rankWithin: null,
  ties: [],
})

/** the same decisions over another making of the round, where some of it may be gone */
export const audienceOver = (audience: Audience, frame: Frame): Audience => {
  const has = (list: readonly { readonly id: string }[]) => {
    const ids = new Set(list.map(({ id }) => id))
    return (id: string) => ids.has(id)
  }
  const unit = has(frame.unitTypes)
  return {
    ...audience,
    items: audience.items.filter(has(frame.items)),
    ties: audience.ties.filter(has(frame.groups)),
    within: audience.within !== null && unit(audience.within) ? audience.within : null,
    rankWithin:
      audience.rankWithin !== null && unit(audience.rankWithin) ? audience.rankWithin : null,
  }
}

/** whether every part of it names something of this publication */
export const audienceFits = (audience: Audience, frame: Frame): boolean => {
  const over = audienceOver(audience, frame)
  return (
    over.items.length === audience.items.length &&
    over.ties.length === audience.ties.length &&
    new Set(audience.ties).size === audience.ties.length &&
    over.within === audience.within &&
    over.rankWithin === audience.rankWithin
  )
}
