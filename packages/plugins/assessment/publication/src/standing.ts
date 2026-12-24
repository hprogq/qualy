import type { StageWindow } from '@qualy/plugin-assessment/plugin'

// When a publication is open, worked out from the clock whenever somebody
// asks. Nothing is written when its time comes, so nothing can be late: what
// is stored is what an administrator decided, never where that has got to.

/** milliseconds since the epoch */
type Instant = number

/**
 * What decides when it opens and closes: a stage of the round, from its
 * beginning to its end, whenever those turn out to be; or times of its own,
 * where no opening means as soon as it is confirmed, and no closing that none
 * has been set.
 */
export type Timing =
  | { readonly kind: 'stage'; readonly stageId: string }
  | {
      readonly kind: 'times'
      readonly opensAt: Instant | null
      readonly closesAt: Instant | null
    }

/** a timing as it is told and written down, with instants a person can read back */
export type TimingSaid =
  | { readonly kind: 'stage'; readonly stageId: string }
  | {
      readonly kind: 'times'
      readonly opensAt: string | null
      readonly closesAt: string | null
    }

export const timingSaid = (timing: Timing): TimingSaid => {
  const said = (at: Instant | null) => (at === null ? null : new Date(at).toISOString())
  return timing.kind === 'stage'
    ? timing
    : { kind: 'times', opensAt: said(timing.opensAt), closesAt: said(timing.closesAt) }
}

export const timingFrom = (said: TimingSaid): Timing => {
  const read = (at: string | null) => (at === null ? null : Date.parse(at))
  return said.kind === 'stage'
    ? said
    : { kind: 'times', opensAt: read(said.opensAt), closesAt: read(said.closesAt) }
}

export interface Decided {
  readonly id: string
  readonly timing: Timing
  /** when an administrator said it may be seen; null while it is a draft */
  readonly confirmedAt: Instant | null
  /** when one ended it before its time */
  readonly endedAt: Instant | null
}

export interface Standing {
  readonly state: 'draft' | 'scheduled' | 'open' | 'ended'
  /** null while nobody can say: a stage without a time, or a draft that opens on confirmation */
  readonly opensAt: Instant | null
  readonly closesAt: Instant | null
  /** what closes it, or did */
  readonly closedBy: 'time' | 'stage' | 'hand' | 'next' | null
  /** the stage it follows; null when it follows none, or one that is no longer there */
  readonly stage: StageWindow | null
}

/** the opening and closing its timing alone gives it */
const windowOf = (
  { timing, confirmedAt, endedAt }: Decided,
  stage: StageWindow | null,
): Pick<Standing, 'opensAt' | 'closesAt' | 'closedBy'> => {
  const starts = timing.kind === 'stage' ? (stage?.startsAt ?? null) : timing.opensAt
  const ends = timing.kind === 'stage' ? (stage?.endsAt ?? null) : timing.closesAt
  // nobody sees it before it was confirmed, whenever its time had come
  const opensAt = starts === null ? null : Math.max(starts, confirmedAt ?? starts)
  return endedAt !== null && (ends === null || endedAt < ends)
    ? { opensAt, closesAt: endedAt, closedBy: 'hand' }
    : {
        opensAt,
        closesAt: ends,
        closedBy: ends === null ? null : timing.kind === 'stage' ? 'stage' : 'time',
      }
}

/**
 * Where every publication of a round stands.
 *
 * All of them together, because one ends when the next one opens: a round has
 * one result on show at a time, and never a gap between two.
 */
export const standingsOf = (
  publications: readonly Decided[],
  stages: readonly StageWindow[],
  now: Instant,
): ReadonlyMap<string, Standing> => {
  const placed = publications.map((publication) => {
    const { timing } = publication
    const stage =
      timing.kind === 'stage' ? (stages.find(({ id }) => id === timing.stageId) ?? null) : null
    return { publication, stage, window: windowOf(publication, stage) }
  })
  const openings = placed
    .flatMap(({ publication, window }) =>
      publication.confirmedAt === null || window.opensAt === null
        ? []
        : // one ended before it opened was never on show, and ends nothing
          window.closesAt !== null && window.closesAt <= window.opensAt
          ? []
          : [{ id: publication.id, at: window.opensAt, confirmed: publication.confirmedAt }],
    )
    .sort((a, b) => a.at - b.at || a.confirmed - b.confirmed || (a.id < b.id ? -1 : 1))

  return new Map(
    placed.map(({ publication, stage, window }): [string, Standing] => {
      if (publication.confirmedAt === null)
        return [publication.id, { state: 'draft', stage, ...window }]
      const next = openings[openings.findIndex(({ id }) => id === publication.id) + 1]
      const shown = openings.some(({ id }) => id === publication.id)
      const { opensAt, closesAt, closedBy } =
        shown && next !== undefined && (window.closesAt === null || next.at < window.closesAt)
          ? { opensAt: window.opensAt, closesAt: next.at, closedBy: 'next' as const }
          : window
      const state =
        closesAt !== null && now >= closesAt
          ? 'ended'
          : opensAt !== null && now >= opensAt
            ? 'open'
            : 'scheduled'
      return [publication.id, { state, opensAt, closesAt, closedBy, stage }]
    }),
  )
}

/** the stage in force at a moment */
export const stageAt = (stages: readonly StageWindow[], at: Instant): StageWindow | undefined =>
  stages.find(
    ({ startsAt, endsAt }) =>
      startsAt !== null && startsAt <= at && (endsAt === null || endsAt > at),
  )

/** a stage somebody could still be shown something in */
export const stillAhead = ({ endsAt }: StageWindow, now: Instant): boolean =>
  endsAt === null || endsAt > now

/** why a publication cannot be given this timing now; null when it can */
export const timingRefusal = (timing: Timing, stages: readonly StageWindow[], now: Instant) => {
  if (timing.kind === 'stage') {
    const stage = stages.find(({ id }) => id === timing.stageId)
    if (stage === undefined) return 'stage-gone' as const
    return stillAhead(stage, now) ? null : ('stage-over' as const)
  }
  if (timing.closesAt === null) return null
  if (timing.closesAt <= now) return 'closes-in-the-past' as const
  return timing.closesAt <= (timing.opensAt ?? now) ? ('closes-before-opening' as const) : null
}
