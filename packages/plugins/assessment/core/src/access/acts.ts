import { REVIEW } from './duties.ts'
import type { Act } from './holdings.ts'
import type { ACT_KINDS } from './kinds.ts'

// What was done about the staff of a round, act by act.
//
// The round's own notes say what it did: each assignment it took on and what
// of it, each refusal, each thing it turned off, all that one act did at one
// time. What the organization did to those assignments it says itself, and it
// is told beside the rest - without having been asked for, and without an
// answer here (§32.124).
//
// Pure: a fold over what acts-db.ts reads.

/** what the notes say of one thing about the staff, as it stood after an act; null once it is gone */
export interface StaffNote {
  readonly kind: 'staff' | 'denial' | 'refusal'
  readonly subject: string
  readonly at: number
  readonly by: string | null
  readonly state: unknown
}

/** an assignment as the organization keeps it, whatever became of it */
export interface AssignmentTold {
  readonly id: string
  readonly userId: string
  readonly roleId: string
  readonly roleName: string
  readonly orgNodeId: string | null
  readonly validUntil: number | null
  readonly revoked: Act | null
  readonly confined: boolean
}

/** a role that stopped carrying something */
export interface Withdrawal {
  readonly roleId: string
  readonly code: string
  readonly withdrawn: Act
}

export type ActKind = (typeof ACT_KINDS)[number]

/** what a list of acts is narrowed to */
export const ACT_GROUPS = {
  organization: ['taken-on', 'accepted', 'refused', 'reopened', 'revoked', 'expired', 'narrowed'],
  temporary: ['appointed', 'extended', 'dismissed', 'handed-over', 'ended'],
  turned: ['off', 'on'],
} as const satisfies Record<string, readonly ActKind[]>
export type ActGroup = keyof typeof ACT_GROUPS

export const groupOf = (kind: ActKind): ActGroup =>
  (Object.keys(ACT_GROUPS) as ActGroup[]).find((group) =>
    (ACT_GROUPS[group] as readonly ActKind[]).includes(kind),
  )!

/** one person's part of an act */
export interface ActPart {
  readonly userId: string
  readonly roleId: string | null
  readonly roleName: string | null
  readonly orgNodeId: string | null
  readonly codes: readonly string[]
  readonly until: number | null
}

export interface StaffAct {
  readonly id: string
  readonly kind: ActKind
  readonly at: number
  readonly by: string | null
  readonly parts: readonly ActPart[]
  /** why, or what was said of it */
  readonly note: string | null
}

interface StaffState {
  readonly user: string
  readonly assignment: string
  readonly origin: 'inherited' | 'explicit'
  readonly note?: string | null
  /** since when each is accepted; a list of them in notes from before that was said */
  readonly permissions: Readonly<Record<string, string>> | readonly string[]
}
interface DenialState {
  readonly user: string
  readonly permission: string
  readonly reason: string | null
}
interface RefusalState extends DenialState {
  readonly assignment: string
}

const codesOf = ({ permissions }: StaffState): ReadonlyMap<string, string> =>
  new Map(
    Array.isArray(permissions)
      ? permissions.map((code: string) => [code, ''])
      : Object.entries(permissions as Record<string, string>),
  )

const sorted = (codes: Iterable<string>) => [...codes].toSorted()

export const actsOf = ({
  notes,
  assignments,
  withdrawals,
  now,
}: {
  /** in the order they were written down */
  readonly notes: readonly StaffNote[]
  readonly assignments: ReadonlyMap<string, AssignmentTold>
  readonly withdrawals: readonly Withdrawal[]
  readonly now: number
}): readonly StaffAct[] => {
  const acts: StaffAct[] = []
  const state = new Map<string, unknown>()
  /** when a source came to hold a capability, and when it let go of it, for what the organization did in between */
  const spans: { source: StaffState; code: string; from: number; to: number }[] = []
  const open = new Map<string, { source: StaffState; code: string; from: number }>()
  const first = notes[0]?.at ?? 0

  const part = (assignment: string, userId: string, codes: Iterable<string>): ActPart => {
    const told = assignments.get(assignment)
    return {
      userId,
      roleId: told?.roleId ?? null,
      roleName: told?.roleName ?? null,
      orgNodeId: told?.orgNodeId ?? null,
      codes: sorted(codes),
      until: told?.validUntil ?? null,
    }
  }

  for (let at = 0; at < notes.length;) {
    const { at: moment, by } = notes[at]!
    // one act is everything written down at one time; a thing written twice in it is as it was left
    const touched = new Map<string, { note: StaffNote; was: unknown }>()
    for (; at < notes.length && notes[at]!.at === moment; at += 1) {
      const note = notes[at]!
      const key = `${note.kind}/${note.subject}`
      const known = touched.get(key)
      touched.set(key, { note, was: known === undefined ? (state.get(key) ?? null) : known.was })
      state.set(key, note.state)
    }
    const found = new Map<ActKind, { parts: ActPart[]; note: string | null }>()
    const add = (kind: ActKind, one: ActPart, note: string | null = null) => {
      const act = found.get(kind) ?? { parts: [], note: null }
      act.parts.push(one)
      act.note ??= note
      found.set(kind, act)
    }
    const accepted = new Set<string>()
    const gone: { was: StaffState }[] = []
    const appointed = new Set<string>()

    for (const [key, { note, was }] of touched) {
      if (note.kind !== 'staff') continue
      const before = was as StaffState | null
      const after = note.state as StaffState | null
      const held = before === null ? new Map<string, string>() : codesOf(before)
      const holds = after === null ? new Map<string, string>() : codesOf(after)
      for (const code of new Set([...held.keys(), ...holds.keys()])) {
        const known = open.get(`${key}/${code}`)
        // accepted anew, or the appointment behind it replaced by another
        const again =
          holds.has(code) &&
          held.has(code) &&
          (holds.get(code) !== held.get(code) || before?.assignment !== after?.assignment)
        if (known !== undefined && (!holds.has(code) || again)) {
          spans.push({ ...known, to: moment })
          open.delete(`${key}/${code}`)
        }
        if (after !== null && holds.has(code) && (!held.has(code) || again)) {
          open.set(`${key}/${code}`, { source: after, code, from: moment })
        }
      }
      if (after === null) {
        if (before?.origin === 'explicit') gone.push({ was: before })
        continue
      }
      const more = [...holds]
        .filter(([code, since]) => held.get(code) !== since)
        .map(([code]) => code)
      if (after.origin === 'explicit') {
        if (before === null) {
          appointed.add(placeOf(assignments.get(after.assignment)))
          add('appointed', part(after.assignment, after.user, holds.keys()), after.note ?? null)
        } else if (before.assignment !== after.assignment) {
          add('extended', part(after.assignment, after.user, holds.keys()), after.note ?? null)
        }
      } else if (more.length > 0) {
        for (const code of more) accepted.add(`${after.assignment}/${code}`)
        add(
          before === null && moment === first ? 'taken-on' : 'accepted',
          part(after.assignment, after.user, more),
        )
      }
    }
    // one that ran out and was given again is given, not taken
    for (const { was } of gone) {
      const told = assignments.get(was.assignment)
      if (!appointed.has(placeOf(told))) {
        add('dismissed', part(was.assignment, was.user, codesOf(was).keys()))
      }
    }
    const answers = new Map<
      string,
      { assignment: string; user: string; codes: string[]; reason: string | null; kind: ActKind }
    >()
    for (const { note, was } of touched.values()) {
      if (note.kind === 'refusal') {
        const said = (note.state ?? was) as RefusalState | null
        if (said === null) continue
        if (note.state === null && accepted.has(`${said.assignment}/${said.permission}`)) continue
        const kind = note.state === null ? 'reopened' : 'refused'
        const known = answers.get(`${kind}/${said.assignment}`) ?? {
          assignment: said.assignment,
          user: said.user,
          codes: [],
          reason: said.reason,
          kind,
        }
        known.codes.push(said.permission)
        answers.set(`${kind}/${said.assignment}`, known)
      }
      if (note.kind === 'denial') {
        const said = (note.state ?? was) as DenialState | null
        if (said === null) continue
        const kind: ActKind = note.state === null ? 'on' : 'off'
        const known = found.get(kind)?.parts.find(({ userId }) => userId === said.user)
        if (known === undefined) {
          add(
            kind,
            {
              userId: said.user,
              roleId: null,
              roleName: null,
              orgNodeId: null,
              codes: [said.permission],
              until: null,
            },
            note.state === null ? null : said.reason,
          )
        } else (known.codes as string[]).push(said.permission)
      }
    }
    for (const { kind, assignment, user, codes, reason } of answers.values()) {
      add(kind, part(assignment, user, codes), kind === 'refused' ? reason : null)
    }

    // somebody appointed and somebody else stopped from reviewing in one go
    // is the one handing over to the other
    const taking = found.get('appointed')
    const leaving = found.get('off')
    if (
      taking !== undefined &&
      leaving !== undefined &&
      leaving.parts.every(({ codes }) => codes.length === 1 && codes[0] === REVIEW)
    ) {
      found.delete('appointed')
      found.delete('off')
      found.set('handed-over', { parts: [...leaving.parts, ...taking.parts], note: taking.note })
    }
    for (const [kind, { parts, note }] of found) {
      acts.push({ id: `${kind}.${String(moment)}`, kind, at: moment, by, parts, note })
    }
  }

  // ---- what happened to them of itself, or in the organization ----
  for (const one of open.values()) spans.push({ ...one, to: Number.POSITIVE_INFINITY })
  const told = new Map<string, StaffAct & { parts: ActPart[] }>()
  const tell = (
    kind: ActKind,
    { at, by }: Act,
    about: string,
    source: StaffState,
    code: string,
  ) => {
    const id = `${kind}.${String(at)}.${about}`
    const act = told.get(id) ?? { id, kind, at, by, parts: [], note: null }
    const known = act.parts.find(
      (one) =>
        one.userId === source.user &&
        one.orgNodeId === (assignments.get(source.assignment)?.orgNodeId ?? null),
    )
    if (known === undefined) act.parts.push(part(source.assignment, source.user, [code]))
    else if (!known.codes.includes(code)) (known.codes as string[]).push(code)
    told.set(id, act)
  }
  for (const { source, code, from, to } of spans) {
    const assignment = assignments.get(source.assignment)
    if (assignment === undefined) continue
    const within = (moment: number) => moment >= from && moment <= to && moment <= now
    // the same role at the same moment is one act of whoever did it, however many held it
    if (assignment.revoked !== null && !assignment.confined && within(assignment.revoked.at)) {
      tell('revoked', assignment.revoked, assignment.roleId, source, code)
    } else if (assignment.validUntil !== null && within(assignment.validUntil)) {
      tell(
        assignment.confined ? 'ended' : 'expired',
        { at: assignment.validUntil, by: null },
        assignment.roleId,
        source,
        code,
      )
    }
    for (const { roleId, code: lost, withdrawn } of withdrawals) {
      if (roleId === assignment.roleId && lost === code && within(withdrawn.at)) {
        tell('narrowed', withdrawn, roleId, source, code)
      }
    }
  }
  return [...acts, ...told.values()].toSorted(
    (one, other) => other.at - one.at || (one.id < other.id ? 1 : one.id > other.id ? -1 : 0),
  )
}

const placeOf = (told: AssignmentTold | undefined) =>
  told === undefined ? '' : `${told.userId}/${told.roleId}/${told.orgNodeId ?? ''}`
