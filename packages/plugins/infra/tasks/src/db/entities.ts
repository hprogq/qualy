import { defineEntity } from '@mikro-orm/core'

// Work that is to be done once nobody is waiting for the answer, a row each.
//
// A row says what kind of work it is and what it is about, and no more: who
// does it reads everything else as it stands by then. So a row that waited an
// hour does not do an hour-old thing, and asking twice for the same thing
// before it was begun is asking once.
//
// No foreign key to a tenant. What the work is about may go away while it
// waits, and then there is nothing left to do - which whoever does it finds
// out by looking, as it has to anyway.

const p = defineEntity.properties

export const BackgroundTask = defineEntity({
  name: 'BackgroundTask',
  tableName: 'background_tasks',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    tenantId: p.uuid(),
    /** which handler does it, e.g. `reports.render` */
    kind: p.string().length(63),
    /** what it is about, as its handler names it: an id, or an id and a part of it */
    subject: p.string().length(127),
    state: p.string().length(15).default('waiting'),
    /** lower first */
    priority: p.smallint(),
    /** not before this */
    dueAt: p.datetime(),
    /** how often it was begun and came to nothing, this time included while it runs */
    attempts: p.integer().default(0),
    /**
     * Who has it: the number moves with every claim, so what a process that
     * lost its claim still writes finds nobody by that number.
     */
    lease: p.integer().default(0),
    /** until when; past it the process that had it is taken for gone */
    leaseUntil: p.datetime().nullable(),
    /** why the last try came to nothing, as a code */
    reason: p.string().length(63).nullable(),
    createdAt: p.datetime(),
    startedAt: p.datetime().nullable(),
    finishedAt: p.datetime().nullable(),
  },
  checks: [
    {
      name: 'chk_background_tasks_state',
      expression: `state IN ('waiting', 'running', 'done', 'failed')`,
    },
    {
      name: 'chk_background_tasks_lease',
      expression: `(state = 'running') = (lease_until IS NOT NULL)`,
    },
    {
      name: 'chk_background_tasks_finished',
      expression: `(state IN ('done', 'failed')) = (finished_at IS NOT NULL)`,
    },
  ],
  indexes: [
    {
      // what is asked for again before it was begun joins what is there
      name: 'uq_background_tasks_waiting',
      expression: `create unique index uq_background_tasks_waiting on background_tasks (kind, subject) where state = 'waiting'`,
    },
    {
      name: 'idx_background_tasks_due',
      expression: `create index idx_background_tasks_due on background_tasks (kind, priority, due_at, id) where state = 'waiting'`,
    },
    {
      name: 'idx_background_tasks_running',
      expression: `create index idx_background_tasks_running on background_tasks (kind, subject) where state = 'running'`,
    },
    {
      name: 'idx_background_tasks_finished',
      expression: `create index idx_background_tasks_finished on background_tasks (finished_at) where finished_at is not null`,
    },
  ],
})

export const entities = [BackgroundTask] as const
