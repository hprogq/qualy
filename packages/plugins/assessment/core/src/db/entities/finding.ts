import { defineEntity } from '@mikro-orm/core'
import { p, tenantOf } from './columns.ts'

/**
 * Something about a round's claims that asked to be looked at, and was.
 *
 * What there is to look at is worked out from the claims each time and stored
 * nowhere; this keeps only that somebody has seen one of them, so that it is
 * not raised again. `covers` is what it consisted of then - the
 * determinations compared, or the versions handed in - and the note holds
 * exactly as long as nothing else has joined it: one more, or one of them
 * determined anew, and it is raised as before.
 *
 * It decides nothing and is part of nobody's record: taking it back deletes
 * the row.
 */
export const CheckedFinding = defineEntity({
  name: 'CheckedFinding',
  tableName: 'checked_findings',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('checked_findings_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    kind: p.string().length(16),
    /** which one it is, as the hash of what makes it one (round-claims/findings.ts) */
    finding: p.string().length(64),
    covers: p.array().columnType('uuid[]'),
    /** who looked at it; a historical fact, deliberately without a foreign key */
    checkedBy: p.uuid(),
    checkedAt: p.datetime().defaultRaw('now()'),
  },
  checks: [
    { name: 'chk_checked_findings_kind', expression: `kind IN ('differ', 'again', 'files')` },
    { name: 'chk_checked_findings_finding', expression: `finding ~ '^[0-9a-f]{64}$'` },
  ],
  indexes: [
    {
      name: 'uq_checked_findings_finding',
      expression:
        'create unique index uq_checked_findings_finding on checked_findings (tenant_id, batch_id, kind, finding)',
    },
  ],
})
