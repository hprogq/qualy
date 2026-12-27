import { Schema } from 'effect'
import { HttpApiEndpoint } from 'effect/http-api'
import { boundedText, uuidInput } from '@qualy/api-kit/schema'
import { Authenticated } from '@qualy/auth-contract/session'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { resourceStatus } from './shared.ts'

// People as they are chosen for something: by the units they stand at, by a
// name, or by a list of numbers. A unit is chosen as the unit, so who that
// comes to is asked for once it is wanted.

/** as many numbers as are looked up at one time */
export const MAX_NUMBERS = 5_000
/** as many people as a choice is told in */
export const MAX_NAMED = 5_000

const person = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** the unit they stand at */
  unitId: Schema.String,
  userTypeId: Schema.String,
  status: resourceStatus,
})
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
] as const
