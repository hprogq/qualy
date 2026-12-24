import { Effect } from 'effect'
import { unreservedClaims } from '../claim-identity.ts'
import { type Claim, claimsOf } from '../claims.ts'
import { addMinutes, type Random } from '../context.ts'
import { randomStream } from '../random-stream.ts'
import type { Student } from '../world.ts'
import type { Filing } from './filing.ts'
import type { TermSetting } from './setting.ts'

// Who files what in a term, and when.

/** what one student files, within what each question allows */
const makeWishes = (term: TermSetting) => {
  const { plan, episodes, persona, scoped, items, personaClaims, liveScenes } = term

  /** the claims each question still has room for, beside what `taken` counts */
  const allowed = (claims: readonly Claim[], taken: Map<string, number>) => {
    const kept: Claim[] = []
    for (const claim of claims) {
      const most = items.get(claim.item)?.spec.maxEntries ?? null
      const used = taken.get(claim.item) ?? 0
      if (most !== null && used >= most) continue
      taken.set(claim.item, used + 1)
      kept.push(claim)
    }
    return kept
  }

  // the persona's own claims leave room for what their episodes file, and
  // for the one they file once filing reopens for its question
  const roomLeft = (student: Student, claims: Claim[]) => {
    const taken = new Map<string, number>()
    const reserved: Claim[] = []
    for (const scene of liveScenes) {
      if (scene.student.id === student.id) {
        taken.set(scene.claim.item, (taken.get(scene.claim.item) ?? 0) + 1)
        reserved.push(scene.claim)
      }
    }
    if (student.id === persona.id) {
      reserved.push(...personaClaims)
      for (const episode of episodes) {
        for (const claim of [episode.first, episode.claim, episode.refiled]) {
          if (claim !== undefined) taken.set(claim.item, (taken.get(claim.item) ?? 0) + 1)
        }
      }
      if (scoped !== undefined) taken.set(scoped.persona.claim.item, 1)
    }
    return allowed(
      unreservedClaims(claims, reserved).filter(
        (claim) => student.id !== persona.id || !(scoped?.items.includes(claim.item) ?? false),
      ),
      taken,
    )
  }

  /**
   * The class lead a visitor signs in as files like the busy cadre they
   * are: three claims at least, on two kinds of question or more, one per
   * activity, within what each question allows.
   */
  const cadreClaims = (student: Student, draws: Random) => {
    const busy: Student = { ...student, activity: Math.max(student.activity, 0.85) }
    const drawn: Claim[] = []
    const named = new Set<string>()
    for (let draw = 0; draw < 6; draw++) {
      for (const claim of claimsOf(busy, plan.term, draws, plan.material)) {
        const what = claim.payload['activity'] ?? claim.payload['name']
        if (typeof what === 'string') {
          if (named.has(`${claim.item}:${what}`)) continue
          named.add(`${claim.item}:${what}`)
        }
        drawn.push(claim)
      }
      const kept = allowed(drawn, new Map())
      if (kept.length >= 3 && new Set(kept.map((claim) => claim.item)).size >= 2) return kept
    }
    return allowed(drawn, new Map())
  }

  /** a claim on a reopened question that waited for its papers */
  const waited = (claim: Claim, draws: Random) =>
    scoped !== undefined &&
    scoped.items.includes(claim.item) &&
    scoped.awaited.includes(String(claim.payload['kind'])) &&
    draws.chance(scoped.late)

  return { roomLeft, cadreClaims, waited }
}

export const fileClaims = (term: TermSetting, { file }: Filing) => {
  const { world, plan, scoped, at, present, onLeave, queue } = term
  const { roomLeft, cadreClaims, waited } = makeWishes(term)

  for (const student of present) {
    if (onLeave.some((one) => one.id === student.id)) continue
    const draws = randomStream('term-filing', plan.term, student.number)
    const claims = roomLeft(
      student,
      student.id === world.cast.classLead.id
        ? cadreClaims(student, draws)
        : claimsOf(student, plan.term, draws, plan.material),
    )
    for (const claim of claims) {
      if (scoped !== undefined && waited(claim, draws)) {
        // in the evenings once the stage reopening its question is in
        const day = draws.int(...scoped.filedOn)
        const hour = draws.chance(0.75) ? draws.int(19, 22) : draws.int(12, 17)
        queue.at(
          addMinutes(at(day, `${String(hour).padStart(2, '0')}:00`), draws.int(0, 59)),
          'file',
          () => Effect.asVoid(file(student, claim)),
        )
        continue
      }
      // evenings mostly, over the four filing days; a last-minute rush on the last one
      const dayOffset = draws.weighted([
        { day: 0, weight: 18 },
        { day: 1, weight: 22 },
        { day: 2, weight: 20 },
        { day: 3, weight: 18 },
        { day: 4, weight: 22 },
      ]).day
      const hour = draws.chance(0.75) ? draws.int(19, 23) : draws.int(9, 17)
      const when = addMinutes(
        at(dayOffset, `${String(hour).padStart(2, '0')}:00`),
        draws.int(0, 59),
      )
      queue.at(when < at(0, '08:05') ? at(0, '08:30') : when, 'file', () =>
        Effect.asVoid(file(student, claim)),
      )
    }
  }
}
