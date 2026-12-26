import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { appointStaff } from './support/correction.ts'
import { rewritableHistory } from './support/history.ts'
import { filledRound } from './support/round-claims.ts'
import { errorOf, ok, one, run, runningBatch, seed } from './support/round.ts'

// Changing who is on a roster: whom it could still take, whoever is taken off
// it and what that ends, and the record of every act.

describe.runIf(postgresAvailable)('changing who is on a roster', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-roster-acts')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  const people = (
    tenantId: string,
    unitId: string,
    typeId: string,
    named: Record<string, string>,
  ) =>
    Effect.forEach(Object.entries(named), ([name, number]) =>
      Effect.map(
        runSql(sql`
          insert into users (tenant_id, display_name, business_no, user_type_id, primary_org_node_id)
          values (${tenantId}, ${name}, ${number}, ${typeId}, ${unitId}) returning id`),
        (rows) => one<{ id: string }>(rows).id,
      ),
    )

  it('offers whoever its administrator manages, by unit, by words and by number', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('acts-sources')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f)
          const admin = f.principal(f.admin)
          yield* people(f.t, f.classA, f.studentType, { Anna: '3001', Annika: '3002' })
          yield* runSql(sql`update users set business_no = '3100' where id = ${f.s2}`)
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p2] }, reason: 'on leave' },
            admin,
          )
          const find = (sought: object) => assessment.findCandidates(f.t, g.batch.id, sought, admin)
          return {
            f,
            sources: yield* assessment.getRosterSources(f.t, g.batch.id, admin),
            unit: yield* find({ unitId: f.classA }),
            words: yield* find({ search: 'ann' }),
            otherKind: yield* find({ unitId: f.classA, userTypeIds: [] }),
            numbers: yield* assessment.findCandidatesByNumber(
              f.t,
              g.batch.id,
              ['3002', '9999', '3100', '3002'],
              admin,
            ),
            student: yield* Effect.exit(
              assessment.getRosterSources(f.t, g.batch.id, f.principal(f.s1)),
            ),
          }
        }),
      ),
    )
    const { f } = told
    expect(told.sources.units.map(({ name }) => name)).toEqual([
      'Root',
      'College A',
      'Class A1',
      'College B',
      'Class B1',
    ])
    expect(told.sources.units.find(({ id }) => id === f.classA)!.people).toEqual([
      { userTypeId: f.studentType, free: 2, gone: 1, inside: 2 },
    ])
    const names = (found: { people: readonly { name: string }[] }) =>
      found.people.map(({ name }) => name)
    expect(names(told.unit.free)).toEqual(['Anna', 'Annika'])
    expect(told.unit.gone).toMatchObject({
      many: 1,
      people: [{ name: 'Li Si', stands: 'gone', reason: 'on leave' }],
    })
    expect(told.unit.inside.many).toBe(2)
    expect(names(told.words.free)).toEqual(['Anna', 'Annika'])
    expect(told.otherKind.free.many).toBe(0)
    expect(told.numbers.people.map(({ name, stands }) => [name, stands])).toEqual([
      ['Annika', 'free'],
      ['Li Si', 'gone'],
    ])
    expect(told.numbers.missing).toEqual(['9999'])
    expect(errorOf<{ _tag: string }>(told.student)?._tag).toBe('ACCESS_DENIED')
  })

  it('takes a whole unit in but whoever is left out of it, and back only whoever is named', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('acts-adding')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f)
          const admin = f.principal(f.admin)
          const [, annika] = yield* people(f.t, f.classA, f.studentType, {
            Anna: '3001',
            Annika: '3002',
            Anton: '3003',
          })
          const off = (participantIds: readonly string[]) =>
            assessment.removeParticipants(f.t, g.batch.id, { whom: { participantIds } }, admin)
          yield* off([g.p1, g.p2])
          const added = yield* assessment.addParticipants(
            f.t,
            g.batch.id,
            {
              units: [{ unitId: f.root, whole: true }],
              userTypeIds: [f.studentType],
              except: [annika!],
              userIds: [f.s2],
            },
            admin,
          )
          const roster = yield* assessment.listRoster(f.t, g.batch.id, {}, admin)
          const again = yield* assessment.addParticipants(
            f.t,
            g.batch.id,
            { units: [{ unitId: f.root, whole: false }], userTypeIds: [f.studentType] },
            admin,
          )
          return { added, again, names: roster.items.map(({ name }) => name).toSorted() }
        }),
      ),
    )
    expect(told.added).toEqual({ added: 2, readmitted: 1 })
    expect(told.names).toEqual([
      'Admin',
      'Anna',
      'Anton',
      'Li Si',
      'Recorder',
      'Reviewer',
      'Wang Wu',
    ])
    expect(told.again).toEqual({ added: 0, readmitted: 0 })
  })

  it('says what a removal ends, and is refused once the list finds somebody else', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment } = yield* filledRound('acts-removal')
          const admin = f.principal(f.admin)
          const matching = { filter: JSON.stringify({ state: ['review', 'owner', 'stuck'] }) }
          const preview = (whom: Parameters<typeof assessment.previewRemoval>[2]) =>
            assessment.previewRemoval(f.t, g.batch.id, whom, admin)
          const one = yield* preview({ participantIds: [g.p1] })
          const all = yield* preview({ matching })
          const but = yield* preview({ matching, except: [g.p3] })
          const remove = (stamp?: string) =>
            assessment.removeParticipants(
              f.t,
              g.batch.id,
              {
                whom: { matching, except: [g.p3] },
                reason: ' on leave ',
                ...(stamp === undefined ? {} : { stamp }),
              },
              admin,
            )
          const unsaid = yield* Effect.exit(remove())
          const stale = yield* Effect.exit(remove(all.stamp))
          const done = yield* remove(but.stamp)
          const after = yield* assessment.listRemovedParticipants(f.t, g.batch.id, {}, admin)
          const states = yield* runSql(sql`
            select e.status, count(*)::int as n from entries e
             where e.batch_id = ${g.batch.id} and e.participant_id in (${g.p1}, ${g.p2})
             group by e.status order by e.status`)
          return { one, all, but, unsaid, stale, done, after, states: states.rows }
        }),
      ),
    )
    // one waits for a reviewer, one was refused and one passed
    expect(told.one).toMatchObject({ people: 1, drafts: 1, held: 0, decided: 2 })
    expect(told.all).toMatchObject({ people: 3, drafts: 3, decided: 3 })
    expect(told.but).toMatchObject({ people: 2, drafts: 2 })
    expect(errorOf<{ _tag: string }>(told.unsaid)?._tag).toBe('ASSESSMENT_ROSTER_SELECTION_CHANGED')
    expect(errorOf<{ _tag: string }>(told.stale)?._tag).toBe('ASSESSMENT_ROSTER_SELECTION_CHANGED')
    expect(told.done).toEqual({ removed: 2 })
    expect(
      told.after.items.map(({ name, reason, byName, claims }) => [name, reason, byName, claims]),
    ).toEqual([
      ['Zhang San', 'on leave', 'Admin', 2],
      ['Li Si', 'on leave', 'Admin', 1],
    ])
    // what was out is a draft again beside the one never handed in; what was decided stands
    expect(told.states).toEqual([
      { status: 'approved', n: 2 },
      { status: 'draft', n: 3 },
      { status: 'rejected', n: 1 },
    ])
  })

  it('lets several people back at once, and says who could not be', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('acts-back')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f)
          const admin = f.principal(f.admin)
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p1, g.p2] } },
            admin,
          )
          yield* runSql(sql`update users set enabled = false where id = ${f.s2}`)
          const nobody = '01900000-0000-7000-8000-000000000000'
          const back = yield* assessment.readmitParticipants(
            f.t,
            g.batch.id,
            { participantIds: [g.p1, g.p2, g.p3, nobody], reason: 'the leave is over' },
            admin,
          )
          return { back, g, nobody }
        }),
      ),
    )
    expect(told.back).toEqual({
      readmitted: 1,
      refused: [
        { participantId: told.g.p2, why: 'user-not-eligible' },
        { participantId: told.nobody, why: 'not-found' },
      ],
    })
  })

  it('keeps a line of every act, with its people, a page at a time', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('acts-record')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f)
          const admin = f.principal(f.admin)
          const [anna] = yield* people(f.t, f.classA, f.studentType, { Anna: '3001' })
          yield* assessment.addParticipants(f.t, g.batch.id, { userIds: [anna!] }, admin)
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p1, g.p2] }, reason: 'on leave' },
            admin,
          )
          const collegeA = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_nodes where tenant_id = ${f.t} and name = 'College A'`,
            ),
          ).id
          yield* runSql(sql`update users set primary_org_node_id = ${collegeA} where id = ${f.s3}`)
          const moved = yield* assessment.listParticipantPlacements(f.t, g.batch.id, {}, admin)
          const marked = yield* assessment.listRoster(f.t, g.batch.id, {}, admin)
          yield* assessment.reconcileParticipantPlacements(
            f.t,
            g.batch.id,
            {
              decisions: moved.items.map((row) => ({
                participantId: row.participantId,
                observedFingerprint: row.observedFingerprint,
                decision: 'sync' as const,
              })),
            },
            admin,
          )
          const list = (request: object, as = admin) =>
            assessment.listRosterChanges(f.t, g.batch.id, request, as)
          const all = yield* list({})
          const first = yield* list({ limit: '2' })
          const second = yield* list({ limit: '2', cursor: first.nextCursor! })
          const removal = all.items.find(({ kind }) => kind === 'excluded')!
          const counsellor = yield* appointStaff(f, g.batch.id, {
            name: 'Counsellor',
            at: f.classA,
            codes: ['assessment.entry.read-all'],
          })
          return {
            all,
            first,
            second,
            opened: yield* assessment.getRosterChange(f.t, g.batch.id, removal.id, {}, admin),
            nobody: yield* Effect.exit(
              assessment.getRosterChange(f.t, g.batch.id, g.p1, {}, admin),
            ),
            wang: yield* list({ search: 'wang' }),
            covered: yield* list({}, f.principal(counsellor.who)),
            marked,
            member: yield* assessment.getParticipant(f.t, g.batch.id, g.p3, admin),
            gone: yield* assessment.getParticipant(f.t, g.batch.id, g.p1, admin),
          }
        }),
      ),
    )
    // until somebody decides, the list says whom the organization has elsewhere
    expect(told.marked.items.flatMap(({ name, moved }) => (moved ? [name] : []))).toEqual([
      'Wang Wu',
    ])
    const said = (page: typeof told.all) => page.items.map(({ kind, many }) => [kind, many])
    expect(said(told.all)).toEqual([
      ['placement-synced', 1],
      ['excluded', 2],
      ['included', 1],
      ['included', 6],
    ])
    const [synced, removed, added, drawn] = told.all.items
    expect(synced!.move).toEqual({ what: 'unit', from: 'Class B1', to: 'College A' })
    expect(removed).toMatchObject({ reason: 'on leave', byName: 'Admin', units: null })
    expect(
      removed!.people
        .toSorted((a, b) => (a.name < b.name ? -1 : 1))
        .map(({ name, onRoster }) => [name, onRoster]),
    ).toEqual([
      ['Li Si', false],
      ['Zhang San', false],
    ])
    expect(added!.units).toBeNull()
    expect(drawn!.units).toEqual(['Root'])
    expect([...said(told.first), ...said(told.second)]).toEqual(said(told.all))
    expect(told.second.nextCursor).toBeNull()
    expect(told.opened).toMatchObject({ many: 2, people: [{}, {}] })
    expect(Exit.isFailure(told.nobody)).toBe(true)
    // an act is told where somebody looked for was in it, and names them
    expect(said(told.wang)).toEqual([
      ['placement-synced', 1],
      ['included', 6],
    ])
    expect(told.wang.items[1]!.people.map(({ name }) => name)).toEqual(['Wang Wu'])
    // and a reader of a class hears of its own people alone
    expect(said(told.covered)).toEqual([
      ['excluded', 2],
      ['included', 1],
      ['included', 3],
    ])
    expect(told.member).toMatchObject({ removed: null, moved: null, opensClaims: true })
    expect(told.member.units.map(({ name }) => name)).toEqual(['Root', 'College A'])
    expect(told.member.record.map(({ kind, byUnit }) => [kind, byUnit])).toEqual([
      ['placement-synced', false],
      ['included', true],
    ])
    expect(told.gone.removed).toMatchObject({ byName: 'Admin', reason: 'on leave' })
  })

  it('says of one person whom each claim that is out may be waiting for', async () => {
    const told = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('acts-member')
          return {
            claims,
            who: yield* assessment.getParticipant(f.t, g.batch.id, g.p1, f.principal(f.admin)),
            recorder: yield* assessment.getParticipant(
              f.t,
              g.batch.id,
              g.p1,
              f.principal(f.recorder),
            ),
          }
        }),
      ),
    )
    expect(told.who.claims).toMatchObject({ all: 3, review: 1 })
    expect(told.who.reviewers).toEqual([
      { entryId: told.claims.waiting.entryId, names: ['Reviewer'] },
    ])
    // recording opens an account and none of the claims in it
    expect(told.recorder.opensClaims).toBe(false)
    expect(told.recorder.reviewers).toEqual([])
  })
})
