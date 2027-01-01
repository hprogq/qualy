import { defineEntity } from '@mikro-orm/core'

// What was done to the institutions of this deployment, and by whom.
//
// Each operation is also in the institution's own trail, for its
// administrators. This is the same seen from the other side - all of them
// together, with the amounts and the name of whoever was at the machine - and
// it outlives what it is about: an institution that was deleted took its own
// trail with it. So no foreign key, and its name as it was then.

const p = defineEntity.properties

export const TenantOperation = defineEntity({
  name: 'TenantOperation',
  tableName: 'tenant_operations',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    at: p.datetime().defaultRaw('now()'),
    tenantId: p.uuid(),
    slug: p.string().length(63),
    /** the command, such as `set` */
    command: p.string().length(31),
    /** what it came to, a line for each thing */
    details: p.text(),
    /** whoever ran it, as the machine knows them */
    operator: p.string().length(255),
  },
  checks: [
    { name: 'chk_tenant_operations_operator_not_blank', expression: `btrim(operator) <> ''` },
  ],
  indexes: [
    {
      name: 'idx_tenant_operations_slug',
      expression: 'create index idx_tenant_operations_slug on tenant_operations (slug, id)',
    },
  ],
})

export const entities = [TenantOperation] as const
