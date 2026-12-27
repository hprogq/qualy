import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiSchema } from 'effect/http-api'
import { BadRequest, boundedText, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied, LastAdministrator } from '@qualy/rbac-contract/effect'
import { rowsFrame, rowsQuery, tableFilter } from '@qualy/table/schema'
import {
  PeopleRefused,
  refusedPerson,
  UserPlacementNotFound,
  UserTypeDisabled,
  UserTypeNotFound,
} from '../server/errors.ts'
import { resourceStatus } from './shared.ts'

// People as they are chosen for something: by the units they stand at, by a
// name, or by a list of numbers. A unit is chosen as the unit, so who that
// comes to is asked for once it is wanted.

/** as many numbers as are looked up at one time */
export const MAX_NUMBERS = 5_000
/** and in the address of a page, which has less room */
export const MAX_NUMBERS_LISTED = 500
export const MAX_NUMBERS_TEXT = 6_000
/** as many people as a choice is told in */
export const MAX_NAMED = 5_000
/** as many people as are changed at one time */
export const MAX_CHANGED = 2_000

const person = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** the unit they stand at */
  unitId: Schema.String,
  userTypeId: Schema.String,
  status: resourceStatus,
})
/** how somebody's account stands: in use, never used yet, with no way in, or out of service */
const personState = Schema.Literals(['active', 'never', 'shut', 'disabled'])
/** somebody as a line of the table says them */
const personLine = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  email: Schema.NullOr(Schema.String),
  unit: Schema.Struct({ id: Schema.String, name: Schema.String }),
  userType: Schema.Struct({ id: Schema.String, name: Schema.String }),
  roles: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  lastSignInAt: Schema.NullOr(Schema.String),
  state: personState,
  /** whether the caller may change them; an account of the system's own is nobody's to change */
  manageable: Schema.Boolean,
})

/** some people, and what is to become of them */
const peopleChange = Schema.Struct({
  userIds: Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_CHANGED)),
  change: Schema.Union([
    Schema.Struct({
      kind: Schema.Literal('move'),
      unitId: uuidInput,
      /** with it the roles each of them held at the unit they leave */
      dropRoles: Schema.Boolean,
    }),
    Schema.Struct({
      kind: Schema.Literal('type'),
      userTypeId: uuidInput,
      /** another unit, where people of that type cannot stay at theirs */
      unitId: Schema.NullOr(uuidInput),
      /** with it the roles people of that type cannot hold */
      dropRoles: Schema.Boolean,
    }),
    Schema.Struct({ kind: Schema.Literal('status'), status: resourceStatus }),
    Schema.Struct({ kind: Schema.Literal('delete') }),
  ]),
})

/** what a file of people may say beside their name and number */
export const EXPORTED = ['email', 'type', 'unit', 'roles', 'last', 'state'] as const

/** only people of these kinds; left out, of any */
const ofKinds = Schema.optional(Schema.Array(uuidInput).check(Schema.isMaxLength(100)))

export const peopleEndpoints = [
  // every unit the caller may read people at, as it is read down a page, with
  // how many of each kind stand right at it and are in service
  HttpApiEndpoint.get('getPeopleUnits', '/iam/people/units', {
    success: Schema.Struct({
      units: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          /** null where the caller's part of the organization begins */
          parentId: Schema.NullOr(Schema.String),
          orgTypeId: Schema.String,
          people: Schema.Array(Schema.Struct({ userTypeId: Schema.String, many: Schema.Number })),
        }),
      ),
      userTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // whoever stands right at a unit, or whom some words find anywhere: the
  // first of them, with how many they are
  HttpApiEndpoint.get('findPeople', '/iam/people', {
    query: Schema.Struct({
      unitId: Schema.optional(uuidInput),
      search: Schema.optional(boundedText(200)),
      userTypeIds: ofKinds,
    }),
    success: Schema.Struct({ people: Schema.Array(person), many: Schema.Number }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // a pasted list may be longer than an address: asked for, and changes nothing
  HttpApiEndpoint.post('findPeopleByNumber', '/iam/people/by-number', {
    payload: Schema.Struct({
      numbers: Schema.Array(
        Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
      ).check(Schema.isMaxLength(MAX_NUMBERS)),
    }),
    success: Schema.Struct({
      people: Schema.Array(person),
      /** the numbers nobody within the caller's reach has */
      missing: Schema.Array(Schema.String),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // who some units come to: everybody in service right at them, or at all
  // there is below them as well, less a few who were let go of
  HttpApiEndpoint.post('namePeople', '/iam/people/named', {
    payload: Schema.Struct({
      units: Schema.Array(Schema.Struct({ unitId: uuidInput, whole: Schema.Boolean })).check(
        Schema.isMaxLength(2_000),
      ),
      except: Schema.Array(uuidInput).check(Schema.isMaxLength(MAX_NAMED)),
      userTypeIds: ofKinds,
    }),
    /** their ids, as many as are told at one time, and how many they are */
    success: Schema.Struct({ userIds: Schema.Array(Schema.String), many: Schema.Number }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // What the page of people knows beside the people themselves: the units the
  // caller sees, the kinds of people and where each may stand, and the doors.
  HttpApiEndpoint.get('getPeopleFrame', '/iam/people/frame', {
    success: Schema.Struct({
      /** as they are read down a page */
      units: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          /** null where the caller's part of the organization begins */
          parentId: Schema.NullOr(Schema.String),
          orgTypeId: Schema.String,
          /** whether people there are the caller's to change, and others theirs to put there */
          manageable: Schema.Boolean,
        }),
      ),
      orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      userTypes: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          /** whether anybody may be given it now */
          assignable: Schema.Boolean,
          /** the kinds of unit they may stand at; null for any */
          stands: Schema.NullOr(Schema.Array(Schema.String)),
        }),
      ),
      /** the doors that let anybody in now */
      ways: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          /** the kinds of people it takes; null for all of them */
          takes: Schema.NullOr(Schema.Array(Schema.String)),
          /** what it finds them by */
          by: Schema.Literals(['email', 'businessNo', 'binding']),
        }),
      ),
    }),
    error: [AccessDenied],
  }).middleware(Authenticated),
  // Everybody the caller may read, a page at a time, narrowed and put in order
  // by the columns, with what every column holds of the rest.
  HttpApiEndpoint.get('listPeople', '/iam/people/table', {
    query: Schema.Struct({
      /** only at this unit and below it */
      unitId: Schema.optional(uuidInput),
      /** only people with these numbers, a comma between two */
      numbers: Schema.optional(Schema.String.check(Schema.isMaxLength(MAX_NUMBERS_TEXT))),
      ...rowsQuery,
    }),
    success: Schema.Struct({
      ...rowsFrame,
      items: Schema.Array(personLine),
      /** how many of them there are right at each unit, whichever unit is chosen */
      units: Schema.Array(Schema.Struct({ id: Schema.String, many: Schema.Number })),
      /** the roles the column of roles names by their ids */
      roles: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      /** the numbers asked for that nobody within the caller's reach has */
      missing: Schema.Array(Schema.String),
    }),
    error: [BadRequest, AccessDenied],
  }).middleware(Authenticated),
  // whom the table lists, as a workbook with as much of each as is asked for
  HttpApiEndpoint.post('exportPeople', '/iam/people/exports', {
    payload: Schema.Struct({
      unitId: Schema.optional(uuidInput),
      search: Schema.optional(boundedText(200)),
      numbers: Schema.optional(Schema.String.check(Schema.isMaxLength(MAX_NUMBERS_TEXT))),
      filter: tableFilter,
      sort: Schema.optional(boundedText(128)),
      says: Schema.Array(Schema.Literals(EXPORTED)),
      /** the clock the moments are written by */
      zone: boundedText(64),
    }),
    success: HttpApiSchema.StreamUint8Array(),
    error: [BadRequest, AccessDenied],
  }).middleware(Authenticated),
  // what changing some people so comes to, and who of them cannot be changed so
  HttpApiEndpoint.post('planPeopleChange', '/iam/people/change-plans', {
    payload: peopleChange,
    success: Schema.Struct({
      refusals: Schema.Array(refusedPerson),
      /** how many of the rest it changes anything for */
      changing: Schema.Number,
      effects: Schema.Array(
        Schema.Struct({
          key: Schema.String,
          label: Schema.String,
          says: Schema.String,
          /** somebody has to do something about it */
          due: Schema.Boolean,
        }),
      ),
    }),
    error: [UserTypeNotFound, UserTypeDisabled, UserPlacementNotFound, AccessDenied],
  }).middleware(Authenticated),
  // all of them, or nobody
  HttpApiEndpoint.post('changePeople', '/iam/people/changes', {
    payload: peopleChange,
    success: Schema.Struct({ changed: Schema.Number }),
    error: [
      PeopleRefused,
      UserTypeNotFound,
      UserTypeDisabled,
      UserPlacementNotFound,
      LastAdministrator,
      AccessDenied,
    ],
  }).middleware(Authenticated),
] as const
