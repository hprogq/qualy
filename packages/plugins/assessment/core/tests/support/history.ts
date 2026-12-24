/** the tables of which the database refuses a rewrite (db/baseline/0001_state_changes.sql) */
const KEPT = 'assessment_keep_history'

/**
 * Lets this suite rewrite what was written down.
 *
 * No door of the product does, and the database refuses it: this is for the
 * suites about what happens when a stored version has come apart all the same.
 */
export const rewritableHistory = (db: { query(text: string): Promise<unknown> }) =>
  db.query(`do $$ declare kept record; begin
    for kept in select tgrelid::regclass as name from pg_trigger where tgname = '${KEPT}' loop
      execute format('alter table %s disable trigger ${KEPT}', kept.name);
    end loop;
  end $$`)
