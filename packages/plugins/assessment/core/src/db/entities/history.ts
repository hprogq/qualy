import { defineEntity } from '@mikro-orm/core'
import { p, tenantOf } from './columns.ts'

/**
 * What the parts of a round became, each time one of them changed.
 *
 * Written by the database alone (db/baseline/0001_state_changes.sql), never by
 * this code: it is what lets a round be read as it stood at any moment since
 * it was made. The records beside it - review events, configuration revisions,
 * roster events - say what somebody meant to do and why; this one says what
 * came of it.
 */
export const BatchStateChange = defineEntity({
  name: 'BatchStateChange',
  tableName: 'batch_state_changes',
  properties: {
    /** counts up within a round, whose changes are made one operation at a time */
    id: p.bigint().primary().generated('identity'),
    tenantId: tenantOf('batch_state_changes_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    kind: p.string().length(16),
    subjectId: p.uuid(),
    /** what it is now; null once it is gone */
    state: p.json<Record<string, unknown>>().nullable(),
    /** when the operation happened, one time for all of it */
    recordedAt: p.datetime(),
    /** who did it; null for the clock, and never a key, so it outlives the account */
    actorId: p.uuid().nullable(),
    /**
     * The transaction's own time, which every other record written with it
     * carries: what ties a change to who made it and why.
     */
    beganAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    {
      name: 'chk_batch_state_changes_kind',
      expression: `kind IN ('round', 'stage', 'group', 'item', 'participant', 'entry', 'staff', 'denial', 'refusal')`,
    },
  ],
  indexes: [
    {
      // the last note of each thing up to a moment
      name: 'idx_batch_state_changes_subject',
      expression:
        'create index idx_batch_state_changes_subject on batch_state_changes (tenant_id, batch_id, kind, subject_id, id desc)',
    },
    {
      // what has changed since a moment
      name: 'idx_batch_state_changes_recorded',
      expression:
        'create index idx_batch_state_changes_recorded on batch_state_changes (tenant_id, batch_id, recorded_at)',
    },
  ],
})
