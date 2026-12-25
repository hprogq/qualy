import { Result, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { assessmentApiGroup } from '../src/api.ts'
import { MAX_PLAN_PHASES } from '../src/api/limits.ts'
import { MAX_SCORE_GROUPS } from '../src/api/items.ts'

// What one request may carry.
//
// The request body's own ceiling is 2 MiB, and every list below is walked by
// the service rather than only stored - reviewed against a plan, asked about
// once per element, written row by row under the batch lock. So a list with
// no bound of its own lets the largest question anybody may ask be decided by
// how short an element can be written. These ask the contract, the way the
// server decodes a request before a handler runs: a refusal here is a 400.

type Endpoints = typeof assessmentApiGroup.endpoints

const endpoint = (name: keyof Endpoints) =>
  (assessmentApiGroup.endpoints as Record<string, Endpoints[keyof Endpoints]>)[name]!

/** the json body schema of one endpoint */
const payloadOf = (name: keyof Endpoints) => {
  const [entry] = [...endpoint(name).payload.values()]
  return entry!.schemas[0] as Schema.Codec<unknown, unknown>
}

const accepts = (schema: Schema.Codec<unknown, unknown>, value: unknown) =>
  Result.isSuccess(Schema.decodeUnknownResult(schema)(value))

const id = (n: number) => `019fd31f-0a15-7092-b49e-${n.toString(16).padStart(12, '0')}`

describe('a review decision', () => {
  const decision = payloadOf('decideReview')
  it('requires the route and stage that the reviewer saw', () => {
    expect(accepts(decision, { decision: 'approve' })).toBe(false)
    expect(
      accepts(decision, {
        decision: 'approve',
        expectedStage: { route: 'normal', stageId: 'class' },
      }),
    ).toBe(true)
    expect(
      accepts(decision, {
        decision: 'approve',
        expectedStage: { route: 'other', stageId: 'class' },
      }),
    ).toBe(false)
  })
})

describe('a plan write', () => {
  const put = payloadOf('putPhases')
  const phases = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      phaseKey: `stage-${index + 1}`,
      displayName: `Stage ${index + 1}`,
    }))

  it('holds as many phases as a plan may, and no more', () => {
    expect(accepts(put, { phases: phases(MAX_PLAN_PHASES) })).toBe(true)
    expect(accepts(put, { phases: phases(MAX_PLAN_PHASES + 1) })).toBe(false)
  })

  it('opens no more actions than the gate knows', () => {
    const codes = Array.from({ length: 64 }, () => 'assessment.entry.create')
    expect(accepts(put, { phases: [{ ...phases(1)[0], permissionProfile: codes }] })).toBe(false)
  })

  it('bounds a template the same way', () => {
    const create = payloadOf('createTemplate')
    expect(accepts(create, { name: 'Long', phases: phases(MAX_PLAN_PHASES + 1) })).toBe(false)
    expect(accepts(payloadOf('updateTemplate'), { phases: phases(MAX_PLAN_PHASES + 1) })).toBe(
      false,
    )
  })
})

describe('reopening a batch', () => {
  const reopen = payloadOf('setBatchStatus')
  const body = (displayName: string) => ({
    status: 'active',
    reason: 'appeals',
    phase: { displayName },
    plannedEntryAt: null,
  })

  // the name lands in the same column as every other phase name; a longer
  // one got past the contract and failed in postgres as a 500
  it('names the new phase within the column it is written to', () => {
    expect(accepts(reopen, body('x'.repeat(100)))).toBe(true)
    expect(accepts(reopen, body('x'.repeat(101)))).toBe(false)
  })
})

// The zone is bound into AT TIME ZONE, and the platform and PostgreSQL read
// some spellings differently: `+08:00` is UTC+8 to one and UTC-8 to the
// other, `+0800` and legacy aliases such as `CTT` are refused by the
// database outright. Only region names reach the service.
describe('a batch time zone', () => {
  const update = payloadOf('updateBatch')
  const create = payloadOf('createBatch')
  const creating = (timezone: string) => ({
    name: 'Zone',
    materialRange: { start: '2026-03-01', end: '2026-09-01' },
    timezone,
    import: { orgNodeIds: [id(1)], userTypeIds: [id(2)] },
  })

  it('takes a region name', () => {
    for (const timezone of [
      'UTC',
      'Asia/Shanghai',
      'Etc/GMT-8',
      'America/Argentina/Buenos_Aires',
    ]) {
      expect(accepts(update, { timezone }), timezone).toBe(true)
    }
    expect(accepts(create, creating('Asia/Shanghai'))).toBe(true)
  })

  it('refuses an offset or an alias the two sides read differently', () => {
    for (const timezone of ['+0800', '+08:00', '+08', '-0530', 'CTT', 'CST', 'PRC']) {
      expect(accepts(update, { timezone }), timezone).toBe(false)
    }
    expect(accepts(create, creating('+08:00'))).toBe(false)
  })
})

// Every person at every unit is an appointment of its own, and all of them
// are made in one transaction: what one request may name is bounded, and what
// the names come to once more by the service.
describe('people appointed for a round', () => {
  const appoint = payloadOf('makeAppointments')
  const ids = (count: number) => Array.from({ length: count }, (_, index) => id(index))
  const asked = (people: number, units: number) => ({
    who: { people: ids(people) },
    roleId: id(1),
    at: { kind: 'named', unitIds: ids(units) },
    until: null,
    note: null,
    from: null,
  })

  it('takes a round full of people, and as many units', () => {
    expect(accepts(appoint, asked(5000, 500))).toBe(true)
    expect(accepts(appoint, asked(5001, 1))).toBe(false)
    expect(accepts(appoint, asked(1, 501))).toBe(false)
  })
})

// Changes are named one by one, or by what a list was narrowed to; the names
// are walked under the round's lock.
describe('changes that are decided on', () => {
  const decide = payloadOf('decideAccessChanges')
  const naming = (count: number) => ({
    act: 'accept',
    changes: { ids: Array.from({ length: count }, (_, index) => `granted.${String(index)}`) },
    reason: null,
  })

  it('takes a roster-sized selection, or every one of a list', () => {
    expect(accepts(decide, naming(5000))).toBe(true)
    expect(accepts(decide, naming(5001))).toBe(false)
    expect(
      accepts(decide, { act: 'read', changes: { every: { state: 'pending' } }, reason: null }),
    ).toBe(true)
  })
})
// The paper's tree arrives whole, and every group is walked up to the top
// looking for a cycle before any of it is written under the batch lock.
describe('a score group tree', () => {
  const put = payloadOf('replaceScoreGroups')
  const groups = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      parentGroupId: null,
      name: `Group ${index + 1}`,
      cap: null,
      floor: null,
    }))

  it('holds as many groups as a paper may, and no more', () => {
    expect(accepts(put, { groups: groups(MAX_SCORE_GROUPS), expectedVersion: 1 })).toBe(true)
    expect(accepts(put, { groups: groups(MAX_SCORE_GROUPS + 1), expectedVersion: 1 })).toBe(false)
  })
})
