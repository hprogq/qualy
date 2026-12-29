import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { Authenticated } from '@qualy/auth-contract/session'
import { AgreementChanged, AgreementUnavailable } from './errors.ts'

// What the signed-in person is asked, and what they said to it. Their own and
// nobody else's: there is no user id anywhere in here.

const agreement = Schema.Struct({
  code: Schema.String,
  name: Schema.String,
  icon: Schema.String,
  /** what it is about; null where it does not concern them any more */
  told: Schema.NullOr(
    Schema.Struct({
      title: Schema.String,
      says: Schema.String,
      facts: Schema.Array(
        Schema.Struct({
          name: Schema.String,
          /** `fresh`: it was not there when they answered */
          lines: Schema.Array(Schema.Struct({ text: Schema.String, fresh: Schema.Boolean })),
        }),
      ),
      ends: Schema.String,
      /** the word that says which words these were */
      digest: Schema.String,
    }),
  ),
  /** nothing until they said something */
  answer: Schema.NullOr(Schema.Literals(['agreed', 'declined'])),
  answeredAt: Schema.NullOr(Schema.String),
  /** they are to be asked: they said nothing yet, or not to what it is now */
  due: Schema.Boolean,
})

export const agreementsApiGroup = HttpApiGroup.make('agreements').add(
  // as many as this assembly declares, and never more
  HttpApiEndpoint.get('listSelfAgreements', '/iam/self/agreements', {
    success: Schema.Struct({ agreements: Schema.Array(agreement) }),
  }).middleware(Authenticated),
  // asked by every open page now and then, so it answers this one thing
  HttpApiEndpoint.get('getSelfAgreementsDue', '/iam/self/agreements/due', {
    success: Schema.Struct({ due: Schema.Boolean }),
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putSelfAgreement', '/iam/self/agreements/answers/:code', {
    params: Schema.Struct({ code: Schema.String.check(Schema.isMaxLength(63)) }),
    payload: Schema.Union([
      Schema.Struct({ answer: Schema.Literal('agreed'), digest: Schema.String }),
      Schema.Struct({ answer: Schema.Literal('declined') }),
    ]),
    success: agreement,
    error: [AgreementUnavailable, AgreementChanged],
  }).middleware(Authenticated),
)

export type OwnAgreement = typeof agreement.Type
