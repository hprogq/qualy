import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { openWorkbook, readTable } from '@qualy/spreadsheet'
import { Assessment } from '../src/server/index.ts'
import { drawTemplate, readLines, tableOf } from '../src/access/workbook.ts'
import { ok, one, reasonsOf, run, seed, type Seeded } from './support/round.ts'
import { holdingsOf, listAccess, pendingChanges, takeOutOfRole } from './support/staff.ts'

// What is done about the people of a round: an offer not taken and taken
// after all, somebody brought in and kept on longer, one handing their review
// work to another - with what was done told afterwards, act by act; and the
// same appointments brought in and taken out as a list.

const HOUR = 3_600_000
const DAY = 24 * HOUR
const REVIEW = 'assessment.review.process'

let db: Awaited<ReturnType<typeof createTestContext>>
beforeAll(async () => {
  if (!postgresAvailable) return
  db = await createTestContext('access-acts', { migrations: 'apply' })
}, 120_000)
afterAll(async () => {
  await db?.dispose()
})

/** a round over the whole seeded tree, which takes on its reviewer and recorder */
const round = (f: Seeded) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    return yield* assessment.createBatch(
      f.t,
      {
        name: 'Staffed',
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
      },
      f.principal(f.admin),
    )
  })

/** opens the seeded role to everybody the seed has, at a class or anywhere above it */
const openTheRole = (f: Seeded) =>
  runSql(sql`
    update roles set eligibility_mode = 'unrestricted', anchor_mode = 'unrestricted'
     where id = ${f.reviewRole}`)

/** somebody given a role of these capabilities by the organization, at the class */
const appointedElsewhere = (f: Seeded, name: string, userId: string, codes: readonly string[]) =>
  Effect.gen(function* () {
    const { id: roleId } = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${f.t}, ${name.toLowerCase()}, ${name}, 'org', 'active', 'allow-list') returning id`),
    )
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      select ${f.t}, ${roleId}, p.id from permissions p where p.code = any(${[...codes]}::text[])`)
    return one<{ id: string }>(
      yield* runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
        values (${f.t}, ${userId}, ${roleId}, ${f.classA}, 'subtree') returning id`),
    ).id
  })

const reasonOf = (failed: Exit.Exit<unknown, unknown>) =>
  reasonsOf(failed).map((entry) => (entry.error as { reason?: string }).reason)

describe.runIf(postgresAvailable)('deciding on what the organization changed', () => {
  it('leaves an offer not taken until somebody takes it after all, and tells each step', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-refusing')
        const assessment = yield* Assessment
        const batch = yield* round(f)
        const admin = f.principal(f.admin)
        const assignmentId = yield* appointedElsewhere(f, 'Deputy', f.s2, [REVIEW])
        const list = (state: 'pending' | 'refused' | 'accepted') =>
          assessment.listAccessChanges(f.t, batch.id, { state }, { page: 1, limit: 50 }, admin)
        const decide = (
          act: 'accept' | 'refuse' | 'reopen' | 'read',
          reason: string | null = null,
        ) =>
          Effect.gen(function* () {
            const all = [
              ...(yield* list('pending')).items,
              ...(yield* list('refused')).items,
            ].filter((change) => change.assignmentId === assignmentId)
            return yield* assessment.decideAccessChanges(
              f.t,
              batch.id,
              { act, changes: { ids: all.map(({ id }) => id) }, reason },
              admin,
            )
          })
        const offered = yield* list('pending')
        const preview = yield* assessment.previewAccessChanges(
          f.t,
          batch.id,
          { act: 'accept', changes: { every: { state: 'pending' } } },
          admin,
        )
        const refused = yield* decide('refuse', 'reviewed by the office this term')
        const afterRefusing = yield* list('refused')
        const mayNot = yield* Effect.exit(decide('read'))
        yield* decide('reopen')
        const waitsAgain = yield* list('pending')
        yield* decide('refuse')
        yield* decide('accept')
        const taken = yield* list('accepted')
        const acts = yield* assessment.listAccessActs(f.t, batch.id, {}, admin)
        const staff = yield* listAccess(assessment, f.t, batch.id, {}, admin)
        return {
          f,
          offered,
          preview,
          refused,
          afterRefusing,
          mayNot,
          waitsAgain,
          taken,
          acts,
          staff,
        }
      }),
    )
    const r = ok(exit)
    expect(r.offered.items).toMatchObject([
      { kind: 'granted', state: 'pending', roleName: 'Deputy', codes: [REVIEW], decided: null },
    ])
    expect(r.preview).toMatchObject({
      many: 1,
      groups: [{ roleName: 'Deputy', kind: 'granted', people: 1 }],
    })
    expect(r.refused).toEqual({ done: 1, left: 0 })
    expect(r.afterRefusing.items).toMatchObject([
      { state: 'refused', decided: { by: 'Admin', reason: 'reviewed by the office this term' } },
    ])
    expect(r.afterRefusing.counts.states).toMatchObject({ pending: 0, refused: 1 })
    // an offer is not a loss, and is not read
    expect(reasonOf(r.mayNot)).toEqual(['nothing-left'])
    expect(r.waitsAgain.items).toHaveLength(1)
    expect(r.taken.items).toMatchObject([{ kind: 'granted', state: 'accepted' }])
    expect(r.staff.staff.find(({ userId }) => userId === r.f.s2)?.effective).toEqual([REVIEW])
    // the last first; taking it answers the refusal before it, and is told once
    expect(r.acts.items.map(({ kind, by }) => [kind, by])).toEqual([
      ['accepted', 'Admin'],
      ['refused', 'Admin'],
      ['reopened', 'Admin'],
      ['refused', 'Admin'],
      ['taken-on', 'Admin'],
    ])
    expect(r.acts.items[3]).toMatchObject({
      note: 'reviewed by the office this term',
      many: 1,
      parts: [{ roleName: 'Deputy', codes: [REVIEW] }],
    })
    expect(r.acts.groups).toEqual({ organization: 5, temporary: 0, turned: 0 })
  })

  it('tells what the organization did beside what the round did, by whoever did it', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-organization')
        const assessment = yield* Assessment
        const batch = yield* round(f)
        const admin = f.principal(f.admin)
        yield* runSql(sql`
          update role_grants set revoked_at = now(), revoked_by = ${f.admin}
           where id = ${f.recordGrant}`)
        yield* takeOutOfRole(f.reviewRole, REVIEW)
        const lost = yield* pendingChanges(assessment, f.t, batch.id, admin)
        const { items } = yield* assessment.listAccessActs(f.t, batch.id, {}, admin)
        const found = yield* assessment.listAccessActs(f.t, batch.id, { search: 'recorder' }, admin)
        const act = yield* assessment.getAccessAct(f.t, batch.id, items[0]!.id, admin)
        const nothing = yield* Effect.exit(
          assessment.getAccessAct(f.t, batch.id, 'accepted.1', admin),
        )
        return { lost, items, found, act, nothing }
      }),
    )
    const { lost, items, found, act, nothing } = ok(exit)
    expect(lost.lost.map(({ kind }) => kind).toSorted()).toEqual(['narrowed', 'revoked'])
    expect(items.map(({ kind }) => kind)).toEqual(['narrowed', 'revoked', 'taken-on'])
    expect(items[1]).toMatchObject({ by: 'Admin', parts: [{ person: { name: 'Recorder' } }] })
    expect(found.items.map(({ kind }) => kind)).toEqual(['revoked', 'taken-on'])
    expect(act.act.kind).toBe('narrowed')
    expect(Exit.isFailure(nothing)).toBe(true)
  })
})

describe.runIf(postgresAvailable)('bringing people in for a round', () => {
  it('gives each the role at their own unit, keeps them on longer, and lets them go', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-appointing')
        yield* openTheRole(f)
        const assessment = yield* Assessment
        const batch = yield* round(f)
        const admin = f.principal(f.admin)
        const ask = (people: readonly string[], until: number | null = null) => ({
          who: { people },
          roleId: f.reviewRole,
          at: { kind: 'own' as const, orgTypeId: f.classType },
          validUntil: until,
          note: 'covers for a colleague',
          from: null,
        })
        const plan = yield* assessment.planAppointments(
          f.t,
          batch.id,
          ask([f.s1, f.s2, f.recorder]),
          admin,
        )
        const until = Date.now() + 3 * DAY
        const made = yield* assessment.makeAppointments(
          f.t,
          batch.id,
          ask([f.s1, f.s2, f.recorder], until),
          admin,
        )
        const again = yield* Effect.exit(
          assessment.makeAppointments(f.t, batch.id, ask([f.s1], until), admin),
        )
        const own = yield* assessment.listTemporaryAccess(
          f.t,
          batch.id,
          {},
          { page: 1, limit: 50 },
          admin,
        )
        const sourceIds = own.items.map(({ holding }) => holding.sourceId!)
        const [first] = sourceIds as [string]
        const later = until + 30 * DAY
        const kept = yield* assessment.extendAppointments(
          f.t,
          batch.id,
          { appointments: { sourceIds: [first] }, validUntil: later },
          admin,
        )
        const past = yield* Effect.exit(
          assessment.extendAppointments(
            f.t,
            batch.id,
            { appointments: { sourceIds: [first] }, validUntil: Date.now() - HOUR },
            admin,
          ),
        )
        const afterwards = yield* assessment.listTemporaryAccess(
          f.t,
          batch.id,
          {},
          { page: 1, limit: 50 },
          admin,
        )
        const consequences = yield* assessment.tellAppointments(
          f.t,
          batch.id,
          { of: { every: { state: 'temporary' } } },
          admin,
        )
        const gone = yield* assessment.revokeAppointments(
          f.t,
          batch.id,
          { appointments: { every: {}, except: [] } },
          admin,
        )
        const acts = yield* assessment.listAccessActs(f.t, batch.id, { group: 'temporary' }, admin)
        const grants = one<{ standing: number }>(
          yield* runSql(sql`
            select count(*)::int standing from role_grants
             where resource_id = ${batch.id} and revoked_at is null`),
        )
        return {
          f,
          plan,
          made,
          again,
          own,
          kept,
          later,
          past,
          afterwards,
          consequences,
          gone,
          acts,
          grants,
        }
      }),
    )
    const r = ok(exit)
    // the recorder belongs to a college, and to no class of it
    expect(r.plan).toMatchObject({
      people: 3,
      making: 2,
      standing: 0,
      unplaced: [{ userId: r.f.recorder }],
      refused: [],
    })
    expect(r.made).toEqual({ made: 2, people: 2, skipped: 1 })
    expect(reasonOf(r.again)).toEqual(['already-staffed'])
    expect(r.own.items).toMatchObject([
      { state: 'near', mine: true, holding: { note: 'covers for a colleague' } },
      { state: 'near' },
    ])
    expect(r.kept).toEqual({ done: 1 })
    expect(reasonOf(r.past)).toEqual(['expiry-in-past'])
    const kept = r.afterwards.items.find(
      ({ holding }) => holding.until === new Date(r.later).toISOString(),
    )
    // the round's record of it is the one it was, with what was said of it
    expect(kept).toMatchObject({ state: 'standing', holding: { note: 'covers for a colleague' } })
    expect(r.consequences).toMatchObject({ many: 2, empties: [] })
    expect(r.consequences.appointments.map(({ person }) => person.name).toSorted()).toEqual([
      'Li Si',
      'Zhang San',
    ])
    expect(r.gone).toEqual({ done: 2 })
    expect(r.grants.standing).toBe(0)
    expect(r.acts.items.map(({ kind, many }) => [kind, many])).toEqual([
      ['dismissed', 2],
      ['extended', 1],
      ['appointed', 2],
    ])
    expect(r.acts.items[2]!.note).toBe('covers for a colleague')
  })

  it('hands the review work of one over to another in one act', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-handover')
        yield* openTheRole(f)
        const assessment = yield* Assessment
        const batch = yield* round(f)
        const admin = f.principal(f.admin)
        const asked = {
          who: { people: [f.s2] },
          roleId: f.reviewRole,
          at: { kind: 'named' as const, unitIds: [f.classA] },
          validUntil: null,
          note: 'on leave until spring',
          from: f.reviewer,
        }
        yield* assessment.makeAppointments(f.t, batch.id, asked, admin)
        const mine = yield* Effect.exit(
          assessment.makeAppointments(f.t, batch.id, { ...asked, from: f.admin }, admin),
        )
        const staff = yield* listAccess(assessment, f.t, batch.id, {}, admin)
        const { items } = yield* assessment.listAccessActs(f.t, batch.id, {}, admin)
        const before = yield* holdingsOf(assessment, f.t, batch.id, f.reviewer, admin)
        const back = yield* assessment.turnAccess(
          f.t,
          batch.id,
          { whom: { userIds: [f.reviewer] }, codes: [REVIEW], off: false, reason: null },
          admin,
        )
        const twice = yield* Effect.exit(
          assessment.turnAccess(
            f.t,
            batch.id,
            { whom: { userIds: [f.reviewer] }, codes: [REVIEW], off: false, reason: null },
            admin,
          ),
        )
        return { f, mine, staff, items, before, back, twice }
      }),
    )
    const r = ok(exit)
    expect(reasonOf(r.mine)).toEqual(['self-adjustment'])
    const of = (userId: string) => r.staff.staff.find((row) => row.userId === userId)
    expect(of(r.f.s2)?.effective).toEqual([REVIEW])
    expect(of(r.f.reviewer)).toMatchObject({ denied: [REVIEW], effective: [] })
    // what the organization gave them stands: it is this round that leaves it aside
    expect(r.before[0]?.codes).toContainEqual([REVIEW, 'held'])
    expect(r.items[0]).toMatchObject({
      kind: 'handed-over',
      many: 2,
      note: 'on leave until spring',
    })
    expect(r.back).toEqual({ people: 1 })
    expect(reasonOf(r.twice)).toEqual(['nothing-left'])
  })
})

describe.runIf(postgresAvailable)('acting on everybody a list finds', () => {
  it('turns it off for all of them but whoever asks and whoever was let go of', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-everybody')
        const assessment = yield* Assessment
        const batch = yield* round(f)
        const admin = f.principal(f.admin)
        const everybody = { every: { codes: [REVIEW] } }
        const asked = yield* assessment.previewTurn(
          f.t,
          batch.id,
          { whom: { every: {} }, codes: [REVIEW] },
          admin,
        )
        const spared = yield* Effect.exit(
          assessment.turnAccess(
            f.t,
            batch.id,
            {
              whom: { ...everybody, except: [f.reviewer] },
              codes: [REVIEW],
              off: true,
              reason: null,
            },
            admin,
          ),
        )
        const turned = yield* assessment.turnAccess(
          f.t,
          batch.id,
          { whom: everybody, codes: [REVIEW], off: true, reason: 'on hold' },
          admin,
        )
        // nobody is on that list any more, whom it was turned off for are found by that
        const back = yield* assessment.turnAccess(
          f.t,
          batch.id,
          { whom: { every: { state: 'off' } }, codes: [REVIEW], off: false, reason: null },
          admin,
        )
        const self = yield* Effect.exit(
          assessment.turnAccess(
            f.t,
            batch.id,
            { whom: { userIds: [f.admin] }, codes: [REVIEW], off: true, reason: null },
            admin,
          ),
        )
        return { f, asked, spared, turned, back, self }
      }),
    )
    const r = ok(exit)
    // the administrator reviews as well, and is nobody to be turned off by themselves
    expect(r.asked.people).toBe(2)
    expect(r.asked.codes).toContainEqual({ code: REVIEW, many: 1 })
    expect(reasonOf(r.spared)).toEqual(['nothing-left'])
    expect(r.turned).toEqual({ people: 1 })
    expect(r.back).toEqual({ people: 1 })
    expect(reasonOf(r.self)).toEqual(['self-adjustment'])
  })
})

const HEADINGS = {
  number: '学工号',
  role: '角色',
  unit: '单位',
  name: '姓名',
  until: '有效期',
  note: '说明',
}

describe('a list of appointments as a file', () => {
  it('reads values set apart by commas, quoted where they hold one', () => {
    expect(tableOf('a,"b, c","d ""e"""\r\nf,,g\n')).toEqual([
      ['a', 'b, c', 'd "e"'],
      ['f', '', 'g'],
      [''],
    ])
  })

  it('finds its columns by their headings, wherever they stand', async () => {
    const text = '\uFEFF名单,,\n角色,学工号,单位\n审核员,2023001,计算机 1 班\n审核员,,软件 1 班\n'
    expect(await readLines(new TextEncoder().encode(text), 'list.csv', [HEADINGS])).toEqual({
      lines: [
        {
          line: 3,
          cells: {
            number: '2023001',
            role: '审核员',
            unit: '计算机 1 班',
            name: '',
            until: '',
            note: '',
          },
        },
      ],
    })
    expect(
      await readLines(new TextEncoder().encode('学工号,角色\n1,2\n'), 'list.csv', [HEADINGS]),
    ).toEqual({ missing: ['unit'] })
  })

  it('comes back from a template the way it was filled in', async () => {
    const bytes = await drawTemplate({
      title: '临时授权',
      headings: HEADINGS,
      choices: { title: '可选内容', roles: ['审核员'], units: ['学院 / 1 班'] },
      lines: [{ role: '审核员', unit: '学院 / 1 班' }],
    })
    const book = await openWorkbook(bytes)
    const table = readTable(book, '临时授权', { headerRow: 1 })
    expect(table.headers.map(({ text }) => text)).toEqual([
      '学工号 *',
      '角色 *',
      '单位 *',
      '姓名',
      '有效期',
      '说明',
    ])
    // nobody was entered yet: there is nothing to bring in
    expect(await readLines(bytes, 'list.xlsx', [HEADINGS])).toEqual({ lines: [] })
  })
})

describe.runIf(postgresAvailable)('appointments brought in and taken out', () => {
  it('says what is wrong with each line, brings in the others, and takes them out again', async () => {
    const exit = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('access-importing')
        yield* openTheRole(f)
        const assessment = yield* Assessment
        const batch = yield* round(f)
        const admin = f.principal(f.admin)
        yield* runSql(sql`
          update users set business_no = case id
            when ${f.s1}::uuid then '2023001' when ${f.s2}::uuid then '2023002'
            when ${f.reviewer}::uuid then 'T001' end
           where id in (${f.s1}, ${f.s2}, ${f.reviewer})`)
        // whatever this institution calls a person's number heads its column
        const blank = yield* assessment.appointmentTemplate(f.t, batch.id, 'blank', 'zh-CN', admin)
        const head = yield* Effect.promise(() => openWorkbook(blank))
        const number = readTable(head, '临时授权', { headerRow: 1 }).headers[0]!.text
        const lines = [
          `${number},角色,单位,姓名,有效期,说明`,
          '2023001,Class reviewer,Class A1,,2099-01-01,covers',
          '2023002,Class reviewer,Class A1,Somebody else,,',
          '9999999,Class reviewer,Class A1,,,',
          '2023002,Nobody knows it,Class A1,,,',
          '2023002,Class reviewer,Elsewhere,,,',
          '2023002,Class reviewer,Class A1,,2020-01-01,',
          '2023001,Class reviewer,Class A1,,,',
          'T001,Class reviewer,Class A1,,,',
        ].join('\n')
        const file = { filename: 'people.csv', bytes: new TextEncoder().encode(lines) }
        const preview = yield* assessment.previewAppointmentImport(f.t, batch.id, file, admin)
        const refused = yield* Effect.exit(
          assessment.importAppointments(f.t, batch.id, { ...file, skipFaults: false }, admin),
        )
        const made = yield* assessment.importAppointments(
          f.t,
          batch.id,
          { ...file, skipFaults: true },
          admin,
        )
        const unread = yield* Effect.exit(
          assessment.previewAppointmentImport(
            f.t,
            batch.id,
            { filename: 'people.xlsx', bytes: new TextEncoder().encode('not a workbook') },
            admin,
          ),
        )
        const bytes = yield* assessment.exportAccess(
          f.t,
          batch.id,
          { whom: { every: {} }, people: true, temporary: true, duties: true, acts: true },
          'zh-CN',
          admin,
        )
        // the sheet of temporary appointments is a list another round takes
        const back = yield* assessment.previewAppointmentImport(
          f.t,
          batch.id,
          { filename: 'taken-out.xlsx', bytes },
          admin,
        )
        const template = yield* assessment.appointmentTemplate(
          f.t,
          batch.id,
          'duties',
          'zh-CN',
          admin,
        )
        return { preview, refused, made, unread, bytes, back, template }
      }),
    )
    const r = ok(exit)
    expect(r.preview.rows.map(({ line, result, fault }) => [line, fault ?? result])).toEqual([
      [2, 'new'],
      [3, 'other-name'],
      [4, 'no-person'],
      [5, 'no-role'],
      [6, 'no-unit'],
      [7, 'bad-until'],
      [8, 'twice'],
      [9, 'standing'],
    ])
    expect(reasonOf(r.refused)).toEqual(['lines-wrong'])
    expect(r.made).toEqual({ made: 1, skipped: 7 })
    expect(reasonOf(r.unread)).toEqual(['file-unreadable'])
    const book = await openWorkbook(r.bytes)
    const sheet = (name: string) => readTable(book, name, { headerRow: 1 })
    expect(sheet('人员与权限').rows.length).toBeGreaterThanOrEqual(4)
    expect(sheet('临时授权').rows).toHaveLength(1)
    expect(sheet('授权记录').rows.length).toBeGreaterThan(1)
    expect(r.back.rows).toMatchObject([{ number: '2023001', result: 'standing' }])
    expect((await openWorkbook(r.template)).worksheets.map(({ name }) => name)).toEqual([
      '临时授权',
      '可选内容',
    ])
  })
})
