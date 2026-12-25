import { sql } from 'kysely'
import type { ScopedKysely } from '@qualy/plugin-database/plugin'

/**
 * Join the tables of a list of claims in the order they are written, and
 * compile nothing, for the rest of the read-only transaction the page runs in.
 *
 * The authorised queue is one round joined to its claim, its question and its
 * person, with the reviewer's standing pulled up beside them as semi-joins,
 * and every one of its statements was planned afresh: about 25 ms of planning
 * against 2 ms of running. The written order is already the one worth running
 * - the rounds narrowed by tenant, state and the reviewer's units, then a key
 * lookup per joined row - so searching for another bought nothing. Measured
 * on the demonstration baseline: planning 16-28 ms down to 4 ms, running
 * unchanged. The table's one long statement is likewise not worth compiling
 * each time it is asked: with 20,000 claims waiting for one reviewer that was
 * 1.3 of its 2.2 seconds.
 *
 * Every answer of every claim is a line of its own there, some hundred
 * thousands of them for a large question, and the default memory for sorting
 * has them written to disk and read back. The room is taken only as far as a
 * table needs it.
 *
 * SET LOCAL ends with the transaction, which is the caller's (the service
 * opens one per page) and never a pooled session.
 */
export const inWrittenOrder = async (k: ScopedKysely<never>) => {
  await sql`set local join_collapse_limit = 1`.execute(k)
  await sql`set local jit = off`.execute(k)
  await sql`set local work_mem = '64MB'`.execute(k)
}
