import { Schema } from 'effect'
import { AuditAction, AuditArea } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// What each person says to it is kept where it is asked, and is their own.
// Whether a round has it is a setting of the round, and goes on record as one.

const m = messageRefs<typeof M>(import.meta.url)

const checksArea = AuditArea.define({
  id: 'assessment-checks',
  name: text(m.audit_area),
  order: 95,
})

export const CheckPolicyChanged = AuditAction.define({
  code: 'assessment.check.policy',
  target: 'assessment.batch',
  version: 1,
  area: checksArea,
  name: text(m.audit_policy),
  details: Schema.Struct({
    enabled: Schema.Boolean,
    /** the other rounds claims are held against, by their names; null where they are held against none */
    repeats: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  }),
})

export const checkActions = [CheckPolicyChanged]
