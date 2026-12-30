import type { SetClaim } from './set.ts'

// What was found of the claims, held against what is right about them.

/** what the product found of one claim, or why it found nothing */
export interface Result {
  readonly id: string
  readonly error?: string
  readonly fields: readonly {
    readonly field: string
    readonly says: 'same' | 'differs' | 'unsaid'
    readonly found: string | null
    readonly note: unknown
  }[]
  readonly values: readonly { readonly determinationId: string; readonly value: unknown }[]
  readonly conditions: readonly {
    readonly basisId: string
    readonly says: 'met' | 'unmet' | 'unclear'
    readonly note: unknown
  }[]
  readonly notices: readonly { readonly kind: string; readonly note: string }[]
}

export const NOTHING = {
  claims: 0,
  /** nothing came of the claim at all */
  failed: 0,
  marks: 0,
  right: 0,
  /** said for sure, and wrong */
  wrong: 0,
  /** what was filed is not what the material says */
  mismatches: 0,
  caught: 0,
  /** something was called a mismatch that is none */
  alarms: 0,
  values: 0,
  valuesRight: 0,
  valuesWrong: 0,
  unmet: 0,
  unmetFound: 0,
  /** conditions that hold, called unmet */
  unmetWrong: 0,
  met: 0,
  metFound: 0,
  remarks: 0,
  remarksFound: 0,
  /** a remark on material there is nothing to remark on */
  remarksIdle: 0,
}
export type Tally = typeof NOTHING

const plain = (value: unknown) =>
  String(value ?? '')
    .normalize('NFKC')
    .replace(/[“”"'‘’`\s]/g, '')

/** whether a proposed value is the right one: numbers within a rounding of each other */
const isValue = (given: unknown, right: string | number | boolean): boolean =>
  typeof right === 'number'
    ? given !== null &&
      given !== undefined &&
      Math.abs(Number(given) - right) <= Math.max(1e-9, Math.abs(right) * 0.002)
    : plain(given) === plain(right)

/** the number of a point of the question, by the id it was given for the run */
const pointOf = (basisId: string): number | null =>
  basisId.startsWith('question:') ? Number(basisId.slice('question:'.length)) : null

const scored = (claim: SetClaim, result: Result): { tally: Tally; misses: readonly string[] } => {
  const tally = { ...NOTHING, claims: 1 }
  const misses: string[] = []
  const miss = (words: string) => misses.push(`${claim.id} ${words}`)
  if (result.error !== undefined) {
    miss(result.error)
    return { tally: { ...tally, failed: 1 }, misses }
  }

  for (const [key, right] of Object.entries(claim.marks)) {
    const one = result.fields.find(({ field }) => field === key)
    const says = one?.says ?? 'unsaid'
    const ok = right.includes(says)
    const isMismatch = right.length === 1 && right[0] === 'differs'
    tally.marks += 1
    if (ok) tally.right += 1
    else if (says !== 'unsaid') tally.wrong += 1
    if (isMismatch) {
      tally.mismatches += 1
      if (says === 'differs') tally.caught += 1
    } else if (says === 'differs' && !ok) tally.alarms += 1
    if (!ok) miss(`${key}: ${says}, not ${right.join(' or ')}; found ${one?.found ?? 'nothing'}`)
  }

  for (const [key, right] of Object.entries(claim.values)) {
    const given = result.values.find(({ determinationId }) => determinationId === key)?.value
    tally.values += 1
    if (isValue(given, right)) tally.valuesRight += 1
    else {
      if (given !== undefined) tally.valuesWrong += 1
      miss(`value of ${key}: ${given === undefined ? 'none' : String(given)}, not ${right}`)
    }
  }

  const called = (wanted: 'met' | 'unmet') =>
    result.conditions.flatMap(({ basisId, says }) => {
      const point = pointOf(basisId)
      return says === wanted && point !== null ? [point] : []
    })
  const [unmet, met] = [called('unmet'), called('met')]
  tally.unmet += claim.unmet.length
  for (const point of claim.unmet) {
    if (unmet.includes(point)) tally.unmetFound += 1
    else miss(`point ${point}: not said to be unmet`)
  }
  for (const point of unmet) {
    if (claim.unmet.includes(point) || claim.mayBeUnmet?.includes(point)) continue
    tally.unmetWrong += 1
    miss(`point ${point}: said to be unmet`)
  }
  for (const point of claim.met ?? []) {
    tally.met += 1
    if (met.includes(point)) tally.metFound += 1
    else if (!unmet.includes(point)) miss(`point ${point}: not said to be met`)
  }

  const remarks = result.notices.map(({ kind, note }) => `${kind} ${note}`)
  const { notice } = claim
  if (notice !== undefined) {
    tally.remarks += 1
    if (notice.some((word) => remarks.some((one) => one.includes(word)))) tally.remarksFound += 1
    else miss(`no remark of ${notice.join(' or ')}`)
  } else if (remarks.length > 0 && claim.mayBeNoticed !== true) {
    tally.remarksIdle += 1
    miss(`remarked: ${remarks.join('; ')}`)
  }
  return { tally, misses }
}

const together = (tallies: readonly Tally[]): Tally =>
  tallies.reduce<Tally>(
    (sum, one) =>
      Object.fromEntries(
        Object.entries(sum).map(([key, many]) => [key, many + one[key as keyof Tally]]),
      ) as Tally,
    NOTHING,
  )

export interface Score {
  readonly all: Tally
  readonly bySet: ReadonlyMap<string, Tally>
  readonly byArea: ReadonlyMap<string, Tally>
  readonly misses: readonly string[]
}

/** every run of every claim that has a result, by what it is of */
export const scoreOf = (claims: readonly SetClaim[], results: readonly Result[]): Score => {
  const each = results.flatMap((result) => {
    const claim = claims.find(({ id }) => id === result.id)
    return claim === undefined ? [] : [{ claim, ...scored(claim, result) }]
  })
  const by = (of: (claim: SetClaim) => string) =>
    new Map(
      [...new Set(each.map(({ claim }) => of(claim)))].map((name) => [
        name,
        together(each.filter(({ claim }) => of(claim) === name).map(({ tally }) => tally)),
      ]),
    )
  return {
    all: together(each.map(({ tally }) => tally)),
    bySet: by(({ set }) => set),
    byArea: by(({ area }) => area),
    misses: each.flatMap(({ misses }) => misses),
  }
}

/** how much of something is right, and none where there is nothing of it */
export const rate = (part: number, whole: number): number | null =>
  whole === 0 ? null : part / whole
