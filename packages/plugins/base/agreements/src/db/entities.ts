import { defineEntity } from '@mikro-orm/core'

// What people said yes or no to, for themselves. An answer is never
// rewritten: saying something else is another row, and the last one counts,
// so that what somebody had agreed to on any day can still be said. One that
// keeps to what was agreed to stands beside the row that says what that was.
//
// No foreign key to the person. That they agreed is on record for as long as
// what was done on it is, whether or not they still have an account.

const p = defineEntity.properties

export const AgreementAnswer = defineEntity({
  name: 'AgreementAnswer',
  tableName: 'agreement_answers',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    userId: p.uuid(),
    /** which agreement, by the code its plugin gave it */
    code: p.string().length(63),
    answer: p.string().length(15),
    /** what it rested on when they were asked, each by what makes it the same one */
    conditions: p.array().columnType('text[]'),
    answeredAt: p.datetime(),
  },
  checks: [
    {
      name: 'chk_agreement_answers_answer',
      expression: `answer IN ('agreed', 'declined', 'kept')`,
    },
  ],
  indexes: [
    {
      name: 'idx_agreement_answers_person',
      expression:
        'create index idx_agreement_answers_person on agreement_answers (tenant_id, user_id, code, id desc)',
    },
  ],
})

export const entities = [AgreementAnswer] as const
