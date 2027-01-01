import { defineEntity } from '@mikro-orm/core'

// What an institution was given of its own, a row for each limit.
//
// There is no row where the deployment's amount holds and nothing was begun
// anew, which is how most institutions are. What a limit is called and what it
// counts belongs to the plugin that holds somebody to it; here it is a name.

const p = defineEntity.properties

export const TenantAllowance = defineEntity({
  name: 'TenantAllowance',
  tableName: 'tenant_allowances',
  properties: {
    tenantId: p.uuid().primary(),
    meter: p.string().length(63).primary(),
    /** whose it is: the institution's as a whole, or the same for each person of it */
    heldBy: p.string().length(15).primary(),
    /** in the unit of the meter; null where only the counting began anew */
    amount: p.bigint().nullable(),
    /** nothing used before this counts */
    countsFrom: p.datetime().nullable(),
    changedAt: p.datetime(),
  },
  checks: [
    { name: 'chk_tenant_allowances_held_by', expression: `held_by IN ('tenant', 'person')` },
    { name: 'chk_tenant_allowances_amount', expression: 'amount IS NULL OR amount >= 0' },
    {
      name: 'chk_tenant_allowances_says_something',
      expression: 'amount IS NOT NULL OR counts_from IS NOT NULL',
    },
  ],
})

/** the institution's table belongs to another plugin, whose entity this one need not know */
export const foreignKeys = [
  `alter table tenant_allowances add constraint fk_tenant_allowances_tenant
     foreign key (tenant_id) references tenants (id) on delete cascade`,
]

export const entities = [TenantAllowance] as const
