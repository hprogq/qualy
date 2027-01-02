import { Effect } from 'effect'
import type { Pool } from 'pg'

// Placing a seeding run in the past.
//
// The services write their own timestamps from the database clock, and none
// of them takes an "as of" - rightly, since nothing in the product should be
// able to write history. So the seeder runs every step now and records, per
// step, the real window it ran in and the moment in the story it stands for.
// Afterwards every recorded timestamp in a known column is moved from its
// window to its moment, keeping its offset inside the window so the order of
// what one step wrote survives.
//
// Only the columns listed below are moved, each named on purpose. Anything a
// run writes into a column that is not listed is found by the check that
// follows the rewrite and stops the seeder: a new column is sorted before it
// is trusted, never swept along or left behind by accident.

/** columns whose value is the moment a step happened, moved with the step */
export const MOVED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  tenants: ['created_at', 'updated_at'],
  tenant_operations: ['at'],
  auth_providers: ['created_at', 'updated_at', 'deleted_at'],
  auth_provider_user_types: ['created_at'],
  user_auth_bindings: ['bound_at', 'revoked_at'],
  permissions: ['created_at', 'updated_at'],
  org_types: ['created_at', 'updated_at'],
  org_type_rules: ['created_at'],
  org_nodes: ['created_at', 'updated_at', 'deleted_at'],
  user_types: ['created_at', 'updated_at'],
  user_type_allowed_org_types: ['created_at'],
  users: ['created_at', 'updated_at', 'deleted_at'],
  roles: ['created_at', 'updated_at'],
  role_permissions: ['created_at'],
  role_allowed_user_types: ['created_at'],
  role_allowed_org_types: ['created_at'],
  role_grants: ['created_at', 'revoked_at'],
  audit_events: ['occurred_at'],
  assessment_batches: ['created_at', 'updated_at'],
  batch_management_anchors: ['created_at'],
  batch_access_sources: ['accepted_at'],
  batch_access_source_permissions: ['created_at'],
  batch_lifecycle_events: ['created_at', 'occurred_at'],
  batch_participants: ['created_at', 'included_at', 'updated_at', 'excluded_at'],
  batch_participant_events: ['occurred_at'],
  roster_imports: ['occurred_at'],
  batch_phases: ['created_at', 'updated_at', 'actual_entry_at'],
  phase_events: ['created_at', 'actual_at', 'processed_at'],
  phase_item_scopes: ['created_at'],
  phase_participant_scopes: ['created_at'],
  score_groups: ['created_at', 'updated_at'],
  assessment_items: ['created_at', 'updated_at', 'voided_at'],
  assessment_item_revisions: ['created_at'],
  entries: ['created_at', 'updated_at'],
  entry_revisions: ['created_at'],
  entry_recognitions: ['created_at'],
  entry_events: ['created_at'],
  review_instances: ['created_at', 'completed_at'],
  review_events: ['created_at'],
  assessment_formula_functions: ['created_at', 'updated_at'],
  assessment_formula_draft_revisions: ['saved_at'],
  assessment_formula_versions: ['published_at', 'metadata_updated_at'],
  assessment_formula_share_scopes: ['shared_at'],
  storage_upload_reservations: ['created_at', 'completed_at'],
  storage_attachments: ['created_at', 'bound_at'],
  review_panels: ['created_at', 'closed_at', 'recognition_locked_at'],
  review_panel_assignments: ['assigned_at'],
  review_votes: ['created_at'],
  review_supplement_requests: ['created_at', 'answered_at', 'cancelled_at'],
  review_supplement_responses: ['created_at'],
  administrative_entry_imports: ['created_at'],
  administrative_entry_import_rows: ['created_at'],
  administrative_record_operations: ['created_at'],
  administrative_record_operation_rows: ['created_at'],
  batch_config_revisions: ['created_at'],
  batch_state_changes: ['began_at', 'recorded_at'],
  administrative_entry_import_events: ['created_at'],
  administrative_record_operation_events: ['created_at'],
  batch_access_denies: ['created_at'],
  batch_access_refusals: ['created_at'],
  checked_findings: ['checked_at'],
  phase_templates: ['created_at', 'updated_at'],
  role_grant_rules: ['created_at'],
  role_permission_withdrawals: ['withdrawn_at'],
  tenant_setting_values: ['created_at', 'updated_at'],
  directory_imports: ['created_at'],
  directory_import_events: ['created_at'],
  directory_import_nodes: ['created_at'],
  directory_import_rows: ['created_at'],
  charters: ['created_at', 'updated_at', 'withdrawn_at'],
  charter_editions: ['created_at', 'updated_at', 'published_at'],
  charter_clauses: ['edited_at'],
  charter_doubts: ['settled_at'],
  charter_pages: ['confirmed_at'],
  charter_pictures: ['drawn_at'],
  charter_shares: ['shared_at'],
  dictionaries: ['created_at', 'updated_at', 'withdrawn_at'],
  dictionary_editions: ['created_at', 'updated_at', 'published_at'],
  dictionary_imports: ['created_at', 'applied_at'],
  dictionary_rows: ['changed_at'],
  dictionary_shares: ['shared_at'],
  item_clauses: ['bound_at'],
  item_dictionaries: ['bound_at'],
  review_points: ['updated_at', 'removed_at'],
  review_point_versions: ['written_at'],
  background_tasks: ['created_at', 'due_at', 'started_at', 'finished_at'],
  tenant_allowances: ['counts_from', 'changed_at'],
}

/**
 * Columns a step writes relative to its own "now" rather than at it: a
 * planned entry an hour ahead, say. They move by the same distance as the row
 * they sit on, which the named companion column says - so they stay the same
 * distance from it after the move.
 */
export const COMPANION_COLUMNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  batch_phases: { planned_entry_at: 'updated_at' },
  phase_events: { planned_at: 'created_at' },
  storage_upload_reservations: { grant_expires_at: 'created_at', cleanup_after: 'created_at' },
  // the time somebody was given, counted from when they were asked
  review_supplement_requests: { due_at: 'created_at' },
  entries: { revise_by: 'updated_at' },
}

/**
 * Columns a service may write a moment after its call has returned - an audit
 * record queued behind the act it records. A value that lands between two
 * windows belongs to the step before it, and is moved with that step.
 */
export const TRAILING_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  audit_events: ['occurred_at'],
}

/**
 * Columns a service stamps from this process's clock (Effect's `Clock`)
 * rather than the database's. The two clocks sit apart by more than the gap
 * between two steps, so such a value is placed by the step's window on this
 * process's clock; read off the database's, it lands in a neighbour's window
 * and moves with that step instead - hours away, now and then.
 */
export const NODE_CLOCK_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  batch_lifecycle_events: ['occurred_at'],
  batch_participants: ['excluded_at'],
  batch_phases: ['actual_entry_at'],
  phase_events: ['actual_at', 'processed_at'],
  storage_upload_reservations: ['created_at', 'completed_at'],
  storage_attachments: ['created_at', 'bound_at'],
}

/** what the library and the tasks write is stamped by this process throughout */
const NODE_CLOCK_TABLES: ReadonlySet<string> = new Set([
  'charters',
  'charter_editions',
  'charter_clauses',
  'charter_doubts',
  'charter_pages',
  'charter_pictures',
  'charter_shares',
  'dictionaries',
  'dictionary_editions',
  'dictionary_imports',
  'dictionary_rows',
  'dictionary_shares',
  'item_clauses',
  'item_dictionaries',
  'review_points',
  'review_point_versions',
  'background_tasks',
])

const onNodeClock = (table: string, column: string) =>
  NODE_CLOCK_TABLES.has(table) || (NODE_CLOCK_COLUMNS[table]?.includes(column) ?? false)

/**
 * Columns whose value can land a moment before the step that wrote it
 * starts: `role_grants.revoked_at` is the statement's `now()`, and now and
 * then it reads earlier than the step's own first clock reading. A value left
 * in the gap between two windows goes with the step that follows it.
 */
export const LEADING_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  role_grants: ['revoked_at'],
}

/** a moment on the database's clock, to the microsecond: a `Date` would cut it short */
type Moment = string

interface Window {
  readonly startedAt: Moment
  readonly endedAt: Moment
  readonly nodeStartedAt: Date
  readonly nodeEndedAt: Date
  readonly at: Date
}

export class Timeline {
  readonly windows: Window[] = []
  started: Moment = '1970-01-01T00:00:00Z'
  readonly #open: () => Pool
  #pool: Pool | undefined

  /**
   * Windows are read off the database's own clock: the services stamp rows
   * with its now(), and a container's clock can sit milliseconds away from
   * this process's - enough to leave a row just outside its step.
   */
  constructor(open: () => Pool) {
    this.#open = open
  }

  /** lets go of its connection, for the database to be copied; it opens another when it needs one */
  async rest(): Promise<void> {
    const pool = this.#pool
    this.#pool = undefined
    await pool?.end()
  }

  async begin(): Promise<void> {
    this.started = await this.#clock()
  }

  #clock = async (): Promise<Moment> =>
    (
      await (this.#pool ??= this.#open()).query<{ now: string }>(
        'select clock_timestamp()::text as now',
      )
    ).rows[0]!.now

  /** the same, for work done outside the service graph */
  async record<A>(at: Date, work: () => Promise<A>): Promise<A> {
    return Effect.runPromise(this.step(at, Effect.promise(work)))
  }

  /** runs a step, recording that it stands for `at` */
  step<A, E, R>(at: Date, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
    const windows = this.windows
    const clock = this.#clock
    return Effect.gen(function* () {
      const nodeStartedAt = new Date()
      const startedAt = yield* Effect.promise(clock)
      const result = yield* effect
      const endedAt = yield* Effect.promise(clock)
      const nodeEndedAt = new Date()
      // this process's clock counts in milliseconds, and the next step is not to begin in this one
      while (Date.now() <= nodeEndedAt.getTime());
      windows.push({ startedAt, endedAt, nodeStartedAt, nodeEndedAt, at })
      return result
    })
  }
}

/**
 * The times said inside a round's notes of its stages, moved as the columns
 * they were read from: when a stage was entered by the step that entered it,
 * and when it is due by the step that first said so. What the last note of a
 * stage says is what its row says.
 */
const STAGE_NOTES = [
  `update batch_state_changes c
      set state = jsonb_set(c.state, '{entered}', to_jsonb(assessment_instant(
            w.at + ((c.state->>'entered')::timestamptz - w.started_at))))
     from demo_windows w
    where c.kind = 'stage' and w.clock = 'node'
      and (c.state->>'entered')::timestamptz between w.started_at and w.ended_at`,
  `update batch_state_changes c
      set state = jsonb_set(c.state, '{planned}', to_jsonb(assessment_instant(
            (c.state->>'planned')::timestamptz + (w.at - w.started_at))))
     from (select distinct on (batch_id, subject_id, state->>'planned')
                  batch_id, subject_id, state->>'planned' as planned, began_at
             from batch_state_changes
            where kind = 'stage' and state->>'planned' is not null
            order by batch_id, subject_id, state->>'planned', id) said,
          demo_windows w
    where c.kind = 'stage' and w.clock = 'db'
      and c.batch_id = said.batch_id and c.subject_id = said.subject_id
      and c.state->>'planned' = said.planned
      and said.began_at between w.started_at and w.ended_at`,
]
const STAGES_AS_THEY_ARE = `update batch_state_changes c
      set state = assessment_state_of_stage(p)
     from batch_phases p
    where c.kind = 'stage' and c.subject_id = p.id
      and c.id = (select max(o.id) from batch_state_changes o
                   where o.kind = 'stage' and o.subject_id = p.id)`

/**
 * A round is read by the order of its notes, which is the order things
 * happened in. Two steps the story puts at one moment each bring their own
 * offsets into it, so what the notes say is dealt out again by its time; the
 * notes of any one thing already are in order, and stay so.
 */
const NOTES_IN_ORDER = `with places as (
    select id, batch_id, row_number() over (partition by batch_id order by id) as place
      from batch_state_changes
  ), told as (
    select id as was, batch_id, kind, subject_id, state, recorded_at, actor_id, began_at,
           row_number() over (partition by batch_id order by recorded_at, id) as place
      from batch_state_changes
  )
  update batch_state_changes c
     set kind = told.kind, subject_id = told.subject_id, state = told.state,
         recorded_at = told.recorded_at, actor_id = told.actor_id, began_at = told.began_at
    from places join told using (batch_id, place)
   where c.id = places.id and told.was <> c.id`

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`

/**
 * Moves every recorded timestamp to the moment its step stands for, in one
 * transaction, then checks that nothing written during the run was left
 * where it was. Returns how many values moved.
 */
export const rewrite = async (pool: Pool, timeline: Timeline): Promise<number> => {
  const client = await pool.connect()
  let moved = 0
  try {
    await client.query('begin')
    // the product keeps what was written as it was written, and notes down
    // every change: this is neither a change nor the product's to refuse
    await client.query(`set local session_replication_role = replica`)
    await client.query(
      `create temporary table demo_windows (clock text, started_at timestamptz, ended_at timestamptz, at timestamptz) on commit drop`,
    )
    for (const window of timeline.windows) {
      await client.query(
        `insert into demo_windows values ('db', $1, $2, $5), ('node', $3, $4, $5)`,
        [window.startedAt, window.endedAt, window.nodeStartedAt, window.nodeEndedAt, window.at],
      )
    }
    const clockOf = (table: string, column: string) => (onNodeClock(table, column) ? 'node' : 'db')
    // before the notes themselves are moved, by which these are placed
    for (const statement of STAGE_NOTES) await client.query(statement)
    // companions first, while the column they follow still holds real time
    for (const [table, companions] of Object.entries(COMPANION_COLUMNS)) {
      for (const [column, follows] of Object.entries(companions)) {
        const result = await client.query(
          `update ${quote(table)} t
              set ${quote(column)} = t.${quote(column)} + (w.at - w.started_at)
             from demo_windows w
            where w.clock = $1
              and t.${quote(follows)} between w.started_at and w.ended_at
              and t.${quote(column)} is not null`,
          [clockOf(table, follows)],
        )
        moved += result.rowCount ?? 0
      }
    }
    for (const [table, columns] of Object.entries(MOVED_COLUMNS)) {
      for (const column of columns) {
        const result = await client.query(
          `update ${quote(table)} t
              set ${quote(column)} = w.at + (t.${quote(column)} - w.started_at)
             from demo_windows w
            where w.clock = $1
              and t.${quote(column)} between w.started_at and w.ended_at`,
          [clockOf(table, column)],
        )
        moved += result.rowCount ?? 0
      }
    }
    // of those tables some columns are the database's own all the same: what
    // one clock did not place, the other does
    for (const [table, columns] of Object.entries(MOVED_COLUMNS)) {
      if (!NODE_CLOCK_TABLES.has(table)) continue
      for (const column of columns) {
        const result = await client.query(
          `update ${quote(table)} t
              set ${quote(column)} = w.at + (t.${quote(column)} - w.started_at)
             from demo_windows w
            where w.clock = 'db'
              and t.${quote(column)} between w.started_at and w.ended_at`,
        )
        moved += result.rowCount ?? 0
      }
    }
    // what trailed its step: the latest window that began before it
    for (const [table, columns] of Object.entries(TRAILING_COLUMNS)) {
      for (const column of columns) {
        const result = await client.query(
          `update ${quote(table)} t
              set ${quote(column)} = (
                select w.at + (t.${quote(column)} - w.started_at)
                  from demo_windows w
                 where w.clock = 'db'
                   and w.started_at <= t.${quote(column)}
                 order by w.started_at desc
                 limit 1
              )
            where t.${quote(column)} between $1 and clock_timestamp()`,
          [timeline.started],
        )
        moved += result.rowCount ?? 0
      }
    }
    // what led its step: the earliest window that began after it
    for (const [table, columns] of Object.entries(LEADING_COLUMNS)) {
      for (const column of columns) {
        const result = await client.query(
          `update ${quote(table)} t
              set ${quote(column)} = (
                select w.at
                  from demo_windows w
                 where w.clock = 'db'
                   and w.started_at >= t.${quote(column)}
                 order by w.started_at
                 limit 1
              )
            where t.${quote(column)} between $1 and clock_timestamp()`,
          [timeline.started],
        )
        moved += result.rowCount ?? 0
      }
    }
    await client.query(STAGES_AS_THEY_ARE)
    await client.query(NOTES_IN_ORDER)
    await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
  await requireNothingLeftBehind(pool, timeline)
  return moved
}

/**
 * Every timestamp column in the schema, asked whether it still holds a value
 * from the run. One that does is either a column this file does not list or
 * a write that happened outside every recorded step - both are refused.
 */
const requireNothingLeftBehind = async (pool: Pool, timeline: Timeline) => {
  const columns = await pool.query<{ table_name: string; column_name: string }>(`
    select table_name, column_name from information_schema.columns
     where table_schema = 'public' and data_type = 'timestamp with time zone'`)
  const left: string[] = []
  for (const { table_name, column_name } of columns.rows) {
    const found = await pool.query<{ n: string }>(
      `select count(*)::text as n from ${quote(table_name)}
        where ${quote(column_name)} between $1 and clock_timestamp()`,
      [timeline.started],
    )
    if (found.rows[0]!.n !== '0') left.push(`${table_name}.${column_name} (${found.rows[0]!.n})`)
  }
  if (left.length > 0) {
    throw new Error(
      `these columns still hold times from the seeding run: ${left.join(', ')}. List each in tools/demo/timeline.ts, or make the step that wrote it a recorded one`,
    )
  }
}
