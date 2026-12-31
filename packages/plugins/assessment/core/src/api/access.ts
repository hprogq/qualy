import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  numberedPageOf,
  numberedPageQuery,
  pageOf,
  pageQuery,
  uuidInput,
} from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  AccessInvalid,
  AccessRecordNotFound,
  AdministrativeImportBusy,
  BatchNotFound,
  BatchReadOnly,
  ExportTooLarge,
} from '../errors.ts'
import {
  ACT_GROUP_NAMES,
  ACT_KINDS,
  CHANGE_ACTS,
  CHANGE_KINDS,
  CHANGE_STATES,
  DUTY_STANDINGS,
  LASTING,
  LOSSES,
  MARKS,
  STAFF_STATES,
  TEMPORARY_STATES,
} from '../access/kinds.ts'
import { MAX_NUMBERS_PASTED } from './limits.ts'
import { chosenPeople, idsUpTo } from './shared.ts'

// Who may work on a round: the permissions the organization gave them that
// the round took on, what it has not answered yet, what it turned off, whom
// it brought in for itself, and which steps of review are provided for
// (§32.45, §32.124).

const ofRound = Schema.Struct({ batchId: uuidInput })
const instant = Schema.String
const maybe = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema)
const reason = maybe(boundedText(500))
const search = Schema.optional(boundedText(100))
/** one of them or several: a repeated query parameter is a list either way */
const several = <S extends Schema.Top>(one: S) =>
  Schema.optional(Schema.Union([one, Schema.Array(one)]))
/** a moment something runs until, as a form sends it */
const until = maybe(Schema.String.check(Schema.isMaxLength(40)))

/** somebody and when; nobody for the clock */
const act = Schema.Struct({ at: instant, by: maybe(Schema.String) })

export const staffPerson = Schema.Struct({
  userId: Schema.String,
  name: Schema.String,
  businessNo: maybe(Schema.String),
  /** what kind of person they are, and the unit they belong to where the reader may know it */
  type: Schema.String,
  unit: maybe(Schema.String),
  /** the reader, who changes nothing about themselves */
  self: Schema.Boolean,
  enabled: Schema.Boolean,
})

/** where something is held: at a unit, or everywhere in the organization */
const place = Schema.Struct({
  unitId: maybe(Schema.String),
  /** null where it is held everywhere, and for a unit the reader does not run (§32.94) */
  unitName: maybe(Schema.String),
})

const CODE_STANDINGS = ['held', 'offered', 'refused', 'lost'] as const

/** one assignment as the round has it */
const holdingView = Schema.Struct({
  assignmentId: Schema.String,
  /** the round's record of it; null while nothing of it was ever accepted */
  sourceId: maybe(Schema.String),
  origin: Schema.Literals(['inherited', 'explicit']),
  roleId: Schema.String,
  roleName: Schema.String,
  ...place.fields,
  /** a unit alone, and not what is under it */
  alone: Schema.Boolean,
  until: maybe(instant),
  note: maybe(Schema.String),
  granted: act,
  codes: Schema.Array(
    Schema.Struct({
      code: Schema.String,
      standing: Schema.Literals(CODE_STANDINGS),
      /** how it was lost */
      how: maybe(Schema.Literals(LOSSES)),
      /** since when it stands so, and by whom */
      since: act,
    }),
  ),
})

const staffRow = Schema.Struct({
  person: staffPerson,
  holdings: Schema.Array(
    Schema.Struct({
      sourceId: maybe(Schema.String),
      origin: Schema.Literals(['inherited', 'explicit']),
      roleName: Schema.String,
      ...place.fields,
      until: maybe(instant),
    }),
  ),
  /** how each capability stands, all their assignments taken together */
  marks: Schema.Record(Schema.String, Schema.Literals(MARKS)),
  states: Schema.Array(Schema.Literals(STAFF_STATES)),
  until: maybe(instant),
  lasting: Schema.Literals(LASTING),
  /** as seen from the unit a list is of: at it or under it, or above it */
  side: maybe(Schema.Literals(['here', 'above'])),
})

const counted = Schema.Struct({ id: Schema.String, name: Schema.String, many: Schema.Number })
const tally = <const Keys extends readonly [string, ...string[]]>(keys: Keys) =>
  Schema.Struct(
    Object.fromEntries(keys.map((key) => [key, Schema.Number])) as {
      [Key in Keys[number]]: typeof Schema.Number
    },
  )

const someCodes = Schema.Array(Schema.String.check(Schema.isMaxLength(100))).check(
  Schema.isMaxLength(20),
)
const manyNumbers = Schema.Array(Schema.String.check(Schema.isMaxLength(64))).check(
  Schema.isMaxLength(MAX_NUMBERS_PASTED),
)
const peopleQuery = {
  unitId: Schema.optional(uuidInput),
  search,
  state: Schema.optional(Schema.Literals(STAFF_STATES)),
  roleIds: several(uuidInput),
  codes: several(Schema.String.check(Schema.isMaxLength(100))),
  lasting: Schema.optional(Schema.Literals(LASTING)),
}
const peoplePage = Schema.Struct({
  ...numberedPageOf(staffRow).fields,
  counts: Schema.Struct({
    states: tally(STAFF_STATES),
    roles: Schema.Array(counted),
    codes: Schema.Record(Schema.String, Schema.Number),
    lasting: tally(LASTING),
  }),
})

/** these people, or everybody a list was narrowed to less a few */
const chosenStaff = Schema.Union([
  Schema.Struct({ userIds: idsUpTo(500) }),
  Schema.Struct({
    every: Schema.Struct({
      ...peopleQuery,
      roleIds: Schema.optional(idsUpTo(200)),
      codes: Schema.optional(someCodes),
      numbers: Schema.optional(manyNumbers),
    }),
    except: Schema.optional(idsUpTo(500)),
  }),
])

/** what a change makes of a step of review */
const reviewEffect = Schema.Struct({
  dutyId: Schema.String,
  unitName: maybe(Schema.String),
  steps: Schema.Array(Schema.String),
  now: Schema.Number,
  /** once it is accepted */
  after: Schema.Number,
})

const changeView = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(CHANGE_KINDS),
  state: Schema.Literals(CHANGE_STATES),
  person: staffPerson,
  assignmentId: Schema.String,
  roleId: Schema.String,
  roleName: Schema.String,
  ...place.fields,
  codes: Schema.Array(Schema.String),
  happened: act,
  decided: maybe(Schema.Struct({ ...act.fields, reason: maybe(Schema.String) })),
  /** null where it has nothing to do with review; no step where it is of none */
  review: maybe(Schema.Struct({ effect: maybe(reviewEffect) })),
})

const changesQuery = {
  unitId: Schema.optional(uuidInput),
  search,
  state: Schema.Literals(CHANGE_STATES),
  kind: Schema.optional(Schema.Literals(CHANGE_KINDS)),
  roleIds: several(uuidInput),
}
const changeIds = (most: number) =>
  Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(Schema.isMaxLength(most))
/** these changes, or every one a list was narrowed to less a few */
const chosenChanges = Schema.Union([
  Schema.Struct({ ids: changeIds(5000) }),
  Schema.Struct({
    every: Schema.Struct({ ...changesQuery, roleIds: Schema.optional(idsUpTo(200)) }),
    except: Schema.optional(changeIds(500)),
  }),
])

/** a step of review at one unit, named for whoever reads */
const dutyRef = Schema.Struct({
  id: Schema.String,
  unitId: maybe(Schema.String),
  unitName: maybe(Schema.String),
  steps: Schema.Array(Schema.String),
  /** the roles it is done in */
  roleIds: Schema.Array(Schema.String),
  waiting: Schema.Number,
})

const temporaryQuery = {
  unitId: Schema.optional(uuidInput),
  search,
  state: Schema.optional(Schema.Literals(TEMPORARY_STATES)),
}
/** these appointments, those of some people, or every one a list was narrowed to less a few */
const chosenAppointments = Schema.Union([
  Schema.Struct({ sourceIds: idsUpTo(500) }),
  Schema.Struct({ of: chosenStaff }),
  Schema.Struct({
    every: Schema.Struct(temporaryQuery),
    except: Schema.optional(idsUpTo(500)),
  }),
])

const temporaryRow = Schema.Struct({
  holding: holdingView,
  person: staffPerson,
  state: Schema.Literals(TEMPORARY_STATES),
  /** the reader may change and revoke it */
  mine: Schema.Boolean,
  /** the steps nobody would be left for once it runs out */
  empties: Schema.Array(dutyRef),
})

const emptyUnit = Schema.Struct({
  /** nothing for a role nobody holds anywhere */
  id: maybe(Schema.String),
  name: maybe(Schema.String),
  /** the unit it is a part of, where the reader runs that as well */
  above: maybe(Schema.Struct({ id: Schema.String, name: Schema.String })),
  /** how many people of the round are in it */
  people: Schema.Number,
})

const dutyRow = Schema.Struct({
  ...dutyRef.fields,
  roles: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  people: Schema.Number,
  reviewers: Schema.Array(
    Schema.Struct({
      userId: Schema.String,
      name: Schema.String,
      until: maybe(instant),
      /** is on the roster themselves, below this unit, and cannot judge their own claims */
      own: Schema.Boolean,
    }),
  ),
  off: Schema.Array(Schema.Struct({ userId: Schema.String, name: Schema.String })),
  since: maybe(instant),
  standing: Schema.Literals(DUTY_STANDINGS),
  vacantFrom: maybe(instant),
})

const actPart = Schema.Struct({
  person: staffPerson,
  roleName: maybe(Schema.String),
  ...place.fields,
  codes: Schema.Array(Schema.String),
  until: maybe(instant),
})
const actView = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(ACT_KINDS),
  ...act.fields,
  note: maybe(Schema.String),
  /** how many people it was about, of whom the first are given */
  many: Schema.Number,
  parts: Schema.Array(actPart),
})

const ROLE_REFUSALS = [
  'user-type',
  'org-type',
  'person-disabled',
  'authority',
  'self-escalation',
  'unavailable',
  'beyond-batch',
] as const

const appointing = Schema.Struct({
  who: chosenPeople,
  roleId: uuidInput,
  /** each at their own unit of a kind, or everybody at these */
  at: Schema.Union([
    Schema.Struct({ kind: Schema.Literal('own'), orgTypeId: uuidInput }),
    Schema.Struct({ kind: Schema.Literal('named'), unitIds: idsUpTo(500) }),
  ]),
  until,
  note: reason,
  /** whose review work they take over */
  from: maybe(uuidInput),
})

const pairView = Schema.Struct({
  person: staffPerson,
  unitName: maybe(Schema.String),
  refusal: maybe(Schema.Literals(ROLE_REFUSALS)),
})

/** a list that is brought in, as the file it is: small enough to be sent as it stands */
const importFile = {
  filename: boundedText(255),
  /** its bytes in base64 */
  content: Schema.String.check(Schema.isMaxLength(4_000_000)),
}
const IMPORT_FAULTS = [
  'no-person',
  'other-name',
  'no-role',
  'no-unit',
  'which-unit',
  'bad-until',
  'twice',
  ...ROLE_REFUSALS,
] as const

export const accessEndpoints = [
  // the units of the round with how many people hold something at each, and
  // how much there is on each of the page's lists
  HttpApiEndpoint.get('getAccess', '/assessment/batches/:batchId/access', {
    params: ofRound,
    query: Schema.Struct({ unitId: Schema.optional(uuidInput) }),
    success: Schema.Struct({
      people: Schema.Number,
      units: Schema.Array(
        Schema.Struct({
          ...counted.fields,
          parentId: maybe(Schema.String),
          orgTypeId: Schema.String,
          sortOrder: Schema.Number,
          /** a step at it or under it has nobody */
          vacant: Schema.Boolean,
        }),
      ),
      /** on each list, seen from the unit that was asked for */
      pending: Schema.Number,
      temporary: Schema.Number,
      duties: Schema.Number,
      vacant: Schema.Number,
      /** the claims that wait at steps with nobody */
      stuck: Schema.Number,
      acts: Schema.Number,
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  // what a round's own pages say beside their links: how many changes nobody
  // has answered or read yet
  HttpApiEndpoint.get('countAccess', '/assessment/batches/:batchId/access/counts', {
    params: ofRound,
    success: Schema.Struct({ pending: Schema.Number }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('listAccessPeople', '/assessment/batches/:batchId/access/people', {
    params: ofRound,
    query: Schema.Struct({ ...numberedPageQuery, ...peopleQuery }),
    success: peoplePage,
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // the same list for a column of numbers somebody pasted
  HttpApiEndpoint.post('findAccessPeople', '/assessment/batches/:batchId/access/people', {
    params: ofRound,
    payload: Schema.Struct({
      numbers: manyNumbers,
      unitId: Schema.optional(uuidInput),
      page: Schema.optional(Schema.Number),
      limit: Schema.optional(Schema.Number),
    }),
    success: Schema.Struct({ ...peoplePage.fields, missing: Schema.Array(Schema.String) }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getAccessPerson', '/assessment/batches/:batchId/access/people/:userId', {
    params: Schema.Struct({ batchId: uuidInput, userId: uuidInput }),
    success: Schema.Struct({
      person: staffPerson,
      holdings: Schema.Array(holdingView),
      off: Schema.Array(
        Schema.Struct({ code: Schema.String, reason: maybe(Schema.String), ...act.fields }),
      ),
      /** what waits for an answer or for being read, and the offers that were not taken */
      changes: Schema.Array(changeView),
      duties: Schema.Array(
        Schema.Struct({
          ...dutyRef.fields,
          /** how many others review there */
          others: Schema.Number,
        }),
      ),
      /** claims judged by them in this round, and when they last judged one */
      judged: Schema.Number,
      lastJudged: maybe(instant),
      acts: Schema.Array(actView),
    }),
    error: [BatchNotFound, AccessRecordNotFound, AccessDenied],
  }).middleware(Authenticated),

  HttpApiEndpoint.get('listAccessChanges', '/assessment/batches/:batchId/access/changes', {
    params: ofRound,
    query: Schema.Struct({ ...numberedPageQuery, ...changesQuery }),
    success: Schema.Struct({
      ...numberedPageOf(changeView).fields,
      counts: Schema.Struct({
        states: tally(CHANGE_STATES),
        kinds: tally(CHANGE_KINDS),
        roles: Schema.Array(counted),
      }),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // what deciding on these comes to, before it is done
  HttpApiEndpoint.post(
    'previewAccessChanges',
    '/assessment/batches/:batchId/access/changes/previews',
    {
      params: ofRound,
      payload: Schema.Struct({ act: Schema.Literals(CHANGE_ACTS), changes: chosenChanges }),
      success: Schema.Struct({
        many: Schema.Number,
        groups: Schema.Array(
          Schema.Struct({
            roleName: Schema.String,
            kind: Schema.Literals(CHANGE_KINDS),
            codes: Schema.Array(Schema.String),
            people: Schema.Number,
          }),
        ),
        /** the steps with more people to review at them than there were */
        gains: Schema.Number,
        /** the ones that let somebody review where no step of this round is */
        unused: Schema.Number,
      }),
      error: [BatchNotFound, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post(
    'decideAccessChanges',
    '/assessment/batches/:batchId/access/changes/decisions',
    {
      params: ofRound,
      payload: Schema.Struct({
        act: Schema.Literals(CHANGE_ACTS),
        changes: chosenChanges,
        reason,
      }),
      success: Schema.Struct({ done: Schema.Number, left: Schema.Number }),
      error: [BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),

  HttpApiEndpoint.get('listTemporaryAccess', '/assessment/batches/:batchId/access/temporary', {
    params: ofRound,
    query: Schema.Struct({ ...numberedPageQuery, ...temporaryQuery }),
    success: Schema.Struct({
      ...numberedPageOf(temporaryRow).fields,
      states: tally(TEMPORARY_STATES),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // the roles that may be given in this round, and where
  HttpApiEndpoint.get(
    'appointmentOptions',
    '/assessment/batches/:batchId/access/temporary/options',
    {
      params: ofRound,
      success: Schema.Struct({
        roles: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            name: Schema.String,
            codes: Schema.Array(Schema.String),
            steps: Schema.Array(Schema.String),
            orgTypeIds: Schema.Array(Schema.String),
            refusal: maybe(Schema.Literals(ROLE_REFUSALS)),
          }),
        ),
        orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
        units: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            name: Schema.String,
            parentId: maybe(Schema.String),
            orgTypeId: Schema.String,
            sortOrder: Schema.Number,
          }),
        ),
      }),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post(
    'planAppointments',
    '/assessment/batches/:batchId/access/temporary/previews',
    {
      params: ofRound,
      payload: appointing,
      success: Schema.Struct({
        people: Schema.Number,
        /** how many appointments it makes, and to how many people */
        making: Schema.Number,
        givenTo: Schema.Number,
        standing: Schema.Number,
        unplaced: Schema.Array(staffPerson),
        refused: Schema.Array(pairView),
        effects: Schema.Array(
          Schema.Struct({ ...dutyRef.fields, was: Schema.Number, is: Schema.Number }),
        ),
      }),
      error: [BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post('makeAppointments', '/assessment/batches/:batchId/access/temporary', {
    params: ofRound,
    payload: appointing,
    success: Schema.Struct({
      made: Schema.Number,
      people: Schema.Number,
      skipped: Schema.Number,
    }),
    error: [BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.post(
    'extendAppointments',
    '/assessment/batches/:batchId/access/temporary/extensions',
    {
      params: ofRound,
      payload: Schema.Struct({ appointments: chosenAppointments, until }),
      success: Schema.Struct({ done: Schema.Number }),
      error: [BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post(
    'revokeAppointments',
    '/assessment/batches/:batchId/access/temporary/revocations',
    {
      params: ofRound,
      payload: Schema.Struct({ appointments: chosenAppointments }),
      success: Schema.Struct({ done: Schema.Number }),
      error: [BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied, BadRequest],
    },
  ).middleware(Authenticated),
  // which appointments are meant, and what nobody could do any more without them
  HttpApiEndpoint.post('tellAppointments', '/assessment/batches/:batchId/access/temporary/chosen', {
    params: ofRound,
    payload: Schema.Struct({ appointments: chosenAppointments }),
    success: Schema.Struct({
      many: Schema.Number,
      /** the first of them */
      appointments: Schema.Array(
        Schema.Struct({
          sourceId: Schema.String,
          person: staffPerson,
          roleName: Schema.String,
          ...place.fields,
          until: maybe(instant),
        }),
      ),
      empties: Schema.Array(dutyRef),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // a list of them, read as it is written and not yet acted on
  HttpApiEndpoint.post(
    'previewAppointmentImport',
    '/assessment/batches/:batchId/access/temporary/imports/previews',
    {
      params: ofRound,
      payload: Schema.Struct(importFile),
      success: Schema.Struct({
        rows: Schema.Array(
          Schema.Struct({
            line: Schema.Number,
            number: Schema.String,
            /** as the system has them, where there is such a person */
            name: Schema.String,
            role: Schema.String,
            unit: Schema.String,
            result: Schema.Literals(['new', 'standing', 'fault']),
            fault: maybe(Schema.Literals(IMPORT_FAULTS)),
          }),
        ),
      }),
      error: [
        BatchNotFound,
        BatchReadOnly,
        AccessInvalid,
        AdministrativeImportBusy,
        AccessDenied,
        BadRequest,
      ],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.post(
    'importAppointments',
    '/assessment/batches/:batchId/access/temporary/imports',
    {
      params: ofRound,
      payload: Schema.Struct({
        ...importFile,
        /** leaves out the lines that are wrong; without it one of them refuses all */
        skipFaults: Schema.Boolean,
      }),
      success: Schema.Struct({ made: Schema.Number, skipped: Schema.Number }),
      error: [
        BatchNotFound,
        BatchReadOnly,
        AccessInvalid,
        AdministrativeImportBusy,
        AccessDenied,
        BadRequest,
      ],
    },
  ).middleware(Authenticated),
  HttpApiEndpoint.get(
    'appointmentTemplate',
    '/assessment/batches/:batchId/access/temporary/imports/template',
    {
      params: ofRound,
      query: Schema.Struct({ kind: Schema.Literals(['duties', 'blank']) }),
      success: HttpApiSchema.StreamUint8Array(),
      error: [BatchNotFound, AccessDenied],
    },
  ).middleware(Authenticated),

  // turning something off for people in this round, and on again
  HttpApiEndpoint.post('turnAccess', '/assessment/batches/:batchId/access/turns', {
    params: ofRound,
    payload: Schema.Struct({ whom: chosenStaff, codes: someCodes, off: Schema.Boolean, reason }),
    success: Schema.Struct({ people: Schema.Number }),
    error: [BatchNotFound, BatchReadOnly, AccessInvalid, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // what there is to turn off, and what nobody could do any more without it
  HttpApiEndpoint.post('previewTurn', '/assessment/batches/:batchId/access/turns/previews', {
    params: ofRound,
    payload: Schema.Struct({ whom: chosenStaff, codes: someCodes }),
    success: Schema.Struct({
      /** the people it can be done to */
      people: Schema.Number,
      codes: Schema.Array(Schema.Struct({ code: Schema.String, many: Schema.Number })),
      empties: Schema.Array(dutyRef),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),

  HttpApiEndpoint.get('listDuties', '/assessment/batches/:batchId/access/duties', {
    params: ofRound,
    query: Schema.Struct({
      ...numberedPageQuery,
      unitId: Schema.optional(uuidInput),
      search,
      standing: Schema.optional(Schema.Literals(DUTY_STANDINGS)),
    }),
    success: Schema.Struct({ ...numberedPageOf(dutyRow).fields, standings: tally(DUTY_STANDINGS) }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  // every step the questions in use are judged at that somewhere has nobody,
  // with all those units at once: what a round has to appoint people for
  HttpApiEndpoint.get('listVacancies', '/assessment/batches/:batchId/access/vacancies', {
    params: ofRound,
    success: Schema.Struct({
      steps: Schema.Array(
        Schema.Struct({
          /** the kind of unit it stands at; null for one that looks for its role wherever it is held */
          nodeTypeId: maybe(Schema.String),
          roleIds: Schema.Array(Schema.String),
          /** how many units it stands in altogether */
          units: Schema.Number,
          vacant: Schema.Array(emptyUnit),
        }),
      ),
    }),
    error: [BatchNotFound, AccessDenied],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getDuty', '/assessment/batches/:batchId/access/duties/:dutyId', {
    params: Schema.Struct({ batchId: uuidInput, dutyId: Schema.String }),
    success: Schema.Struct({
      duty: dutyRow,
      reviewers: Schema.Array(
        Schema.Struct({
          person: staffPerson,
          roleName: Schema.String,
          origin: Schema.Literals(['inherited', 'explicit']),
          until: maybe(instant),
          off: Schema.Boolean,
          judged: Schema.Number,
          lastJudged: maybe(instant),
        }),
      ),
      changes: Schema.Array(changeView),
      acts: Schema.Array(actView),
    }),
    error: [BatchNotFound, AccessRecordNotFound, AccessDenied],
  }).middleware(Authenticated),

  HttpApiEndpoint.get('listAccessActs', '/assessment/batches/:batchId/access/acts', {
    params: ofRound,
    query: Schema.Struct({
      ...pageQuery,
      group: Schema.optional(Schema.Literals(ACT_GROUP_NAMES)),
      search,
    }),
    success: Schema.Struct({
      ...pageOf(actView).fields,
      groups: tally(ACT_GROUP_NAMES),
    }),
    error: [BatchNotFound, AccessDenied, BadRequest],
  }).middleware(Authenticated),
  HttpApiEndpoint.get('getAccessAct', '/assessment/batches/:batchId/access/acts/:actId', {
    params: Schema.Struct({ batchId: uuidInput, actId: Schema.String }),
    success: Schema.Struct({ act: actView }),
    error: [BatchNotFound, AccessRecordNotFound, AccessDenied],
  }).middleware(Authenticated),

  HttpApiEndpoint.post('exportAccess', '/assessment/batches/:batchId/access/exports', {
    params: ofRound,
    payload: Schema.Struct({
      whom: chosenStaff,
      people: Schema.Boolean,
      temporary: Schema.Boolean,
      duties: Schema.Boolean,
      acts: Schema.Boolean,
    }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [BatchNotFound, AccessDenied, BadRequest, ExportTooLarge],
  }).middleware(Authenticated),
] as const
