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
      /** what it is, or that it was updated; and the day it takes effect */
      says: Schema.String,
      facts: Schema.Array(
        Schema.Struct({
          name: Schema.String,
          /** `fresh`: it was not there when they answered */
          lines: Schema.Array(Schema.Struct({ text: Schema.String, fresh: Schema.Boolean })),
        }),
      ),
      /** what saying no comes to */
      declined: Schema.String,
      /** and saying no after having agreed */
      ends: Schema.String,
      /** the word that says which words these were */
      digest: Schema.String,
    }),
  ),
  /** nothing until they said something; `kept`: not to what came to it since they agreed */
  answer: Schema.NullOr(Schema.Literals(['agreed', 'declined', 'kept'])),
  answeredAt: Schema.NullOr(Schema.String),
  /** it goes on, as far as they agreed to it */
  holds: Schema.Boolean,
  /** they are to be asked: they said nothing yet, or not to what it is now */
  due: Schema.Boolean,
  /** they had agreed, and what they agreed to is no longer enough: they are asked at once */
  lapsed: Schema.Boolean,
})

export const agreementsApiGroup = HttpApiGroup.make('agreements').add(
  // as many as this assembly declares, and never more
  HttpApiEndpoint.get('listSelfAgreements', '/iam/self/agreements', {
    success: Schema.Struct({ agreements: Schema.Array(agreement) }),
  }).middleware(Authenticated),
  // asked by every open page now and then, so it answers this one thing
  HttpApiEndpoint.get('getSelfAgreementsLapsed', '/iam/self/agreements/lapsed', {
    success: Schema.Struct({ lapsed: Schema.Boolean }),
  }).middleware(Authenticated),
  HttpApiEndpoint.put('putSelfAgreement', '/iam/self/agreements/answers/:code', {
    params: Schema.Struct({ code: Schema.String.check(Schema.isMaxLength(63)) }),
    payload: Schema.Union([
      Schema.Struct({ answer: Schema.Literals(['agreed', 'kept']), digest: Schema.String }),
      Schema.Struct({ answer: Schema.Literal('declined') }),
    ]),
    success: agreement,
    error: [AgreementUnavailable, AgreementChanged],
  }).middleware(Authenticated),
)

export type OwnAgreement = typeof agreement.Type
