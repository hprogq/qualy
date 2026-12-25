import { defineEntity } from '@mikro-orm/core'
import { p, tenantOf } from './columns.ts'

// What this batch has accepted of the tenant's authority.
//
// Not roles, and not a copy of them either. A role assignment is the tenant
// saying "this person does this job here"; these rows are the batch saying
// "and I accepted that much of it, on this date". Authority is then read as
//
//   what the assignment still carries  ∩  what this batch accepted
//
// which is the whole point of the acceptance boundary: withdrawing a role, an
// assignment or a capability narrows every batch at once, while granting one
// reaches only the batches whose administrator has since said yes. Without the
// ceiling, an assessment nobody has looked at in a year silently gains
// whatever the tenant added to a role last week.
export const BatchAccessSource = defineEntity({
  name: 'BatchAccessSource',
  tableName: 'batch_access_sources',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_access_sources_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    /**
     * The role assignment this came from. Deliberately no foreign key: a
     * revoked assignment must leave this row behind - it is the record of what
     * was accepted and when - rather than take it away.
     */
    roleAssignmentId: p.uuid(),
    /** who the assignment is for; stored so a person can be read without rbac */
    subjectId: p.uuid(),
    /**
     * inherited: the tenant already gave them this job, and the batch took it
     * on at creation or at a synchronisation.
     * explicit: this batch asked for the assignment itself, for somebody
     * brought in for this round.
     */
    origin: p.string().length(16),
    acceptedAt: p.datetime().defaultRaw('now()'),
    acceptedBy: p.uuid().nullable(),
    /** what whoever brought somebody in for this round wanted said of it */
    note: p.text().nullable(),
  },
  checks: [
    {
      name: 'chk_batch_access_sources_origin',
      expression: `origin IN ('inherited', 'explicit')`,
    },
  ],
  indexes: [
    {
      name: 'uq_batch_access_sources_tenant_id_id',
      expression:
        'create unique index uq_batch_access_sources_tenant_id_id on batch_access_sources (tenant_id, id)',
    },
    {
      name: 'uq_batch_access_sources_assignment',
      expression:
        'create unique index uq_batch_access_sources_assignment on batch_access_sources (tenant_id, batch_id, role_assignment_id)',
    },
    {
      name: 'idx_batch_access_sources_subject',
      expression:
        'create index idx_batch_access_sources_subject on batch_access_sources (tenant_id, batch_id, subject_id)',
    },
  ],
})

/**
 * The ceiling itself: one row per capability this batch said yes to.
 *
 * It says yes to the capability as the role carried it then. One the
 * organization has taken out of the role since (rbac's own record of
 * withdrawals) is not held any more, and does not come back by being put into
 * the role again: that is a new offer, and accepting it moves `createdAt`.
 * The row stays, because what was lost is told until somebody has read it.
 */
export const BatchAccessSourcePermission = defineEntity({
  name: 'BatchAccessSourcePermission',
  tableName: 'batch_access_source_permissions',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_access_source_permissions_tenant_id_tenants_id_fkey'),
    sourceId: p.uuid(),
    permissionCode: p.string().length(127),
    /** since when it stands accepted */
    createdAt: p.datetime().defaultRaw('now()'),
    acceptedBy: p.uuid().nullable(),
    /** accepted when the organization offered it later, not as the round was set up */
    offeredLater: p.boolean().defaultRaw('false'),
    /** somebody has read that it was lost */
    readAt: p.datetime().nullable(),
    readBy: p.uuid().nullable(),
  },
  indexes: [
    {
      name: 'uq_batch_access_source_permissions',
      expression:
        'create unique index uq_batch_access_source_permissions on batch_access_source_permissions (tenant_id, source_id, permission_code)',
    },
  ],
})

/**
 * What this batch takes back, whoever gave it.
 *
 * Held against the person rather than against one source, because that is what
 * an administrator means: somebody who is both a tutor and a year head has two
 * ways to reach the same capability, and turning it off once has to turn it
 * off. A deny against one of the two would read as done and leave the other
 * standing.
 */
export const BatchAccessDeny = defineEntity({
  name: 'BatchAccessDeny',
  tableName: 'batch_access_denies',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_access_denies_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    subjectId: p.uuid(),
    permissionCode: p.string().length(127),
    reason: p.text().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    createdBy: p.uuid().nullable(),
  },
  indexes: [
    {
      name: 'uq_batch_access_denies',
      expression:
        'create unique index uq_batch_access_denies on batch_access_denies (tenant_id, batch_id, subject_id, permission_code)',
    },
  ],
})

/**
 * What the organization offers and this batch does not take.
 *
 * Against the assignment and the capability it would bring, so another
 * assignment of the same person is asked about on its own. It stands until
 * somebody takes it back or accepts after all - or until the organization
 * withdraws the offer and makes it again, which nobody has answered yet.
 */
export const BatchAccessRefusal = defineEntity({
  name: 'BatchAccessRefusal',
  tableName: 'batch_access_refusals',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: tenantOf('batch_access_refusals_tenant_id_tenants_id_fkey'),
    batchId: p.uuid(),
    /** without a foreign key, as the accepted ones are: it outlives what it is about */
    roleAssignmentId: p.uuid(),
    subjectId: p.uuid(),
    permissionCode: p.string().length(127),
    reason: p.text().nullable(),
    createdAt: p.datetime().defaultRaw('now()'),
    createdBy: p.uuid().nullable(),
  },
  indexes: [
    {
      name: 'uq_batch_access_refusals',
      expression:
        'create unique index uq_batch_access_refusals on batch_access_refusals (tenant_id, batch_id, role_assignment_id, permission_code)',
    },
  ],
})
