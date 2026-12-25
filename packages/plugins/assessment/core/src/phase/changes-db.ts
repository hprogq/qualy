import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { db, epoch, msOf } from '../db/sql.ts'
import type { NotedStage, StageMove } from './changes.ts'

// The acts on the stages of a round, out of what was noted of each stage. One
// act has one time however many stages it wrote (assessment_operation_time),
// and several notes of the same stage where it was written more than once.

export interface StageAct {
  /** the first of its notes, for asking what came before it */
  readonly id: string
  readonly at: number
  /** nobody, where the clock did it */
  readonly actorName: string | null
  /** why, where a stage was entered before its time */
  readonly reason: string | null
  /** the timeline template its stages were copied from */
  readonly template: string | null
  readonly moves: readonly StageMove[]
}

/** a noted stage without the lists it carries, which can be thousands of names long */
const noted = (state: RawBuilder<unknown>) =>
  sql<Record<
    string,
    unknown
  > | null>`case when ${state} is null then null else (${state} - 'items' - 'people')
    || jsonb_build_object('items', jsonb_array_length(${state} -> 'items'), 'people', jsonb_array_length(${state} -> 'people')) end`

const instantOf = (value: unknown): number | null =>
  typeof value === 'string' ? Date.parse(value) : null

const stageOf = (state: Readonly<Record<string, unknown>> | null): NotedStage | null =>
  state === null
    ? null
    : {
        order: Number(state['order']),
        name: String(state['name']),
        description: String(state['description'] ?? ''),
        entryNote: String(state['entryNote'] ?? ''),
        planned: instantOf(state['planned']),
        entered: instantOf(state['entered']),
        opens: (state['opens'] as readonly string[] | null) ?? [],
        items: Number(state['items'] ?? 0),
        people: Number(state['people'] ?? 0),
      }

/** a page of them, latest first, from before a given one on */
export const stageActs = (
  tenantId: string,
  batchId: string,
  page: { readonly before?: string | undefined; readonly limit: number },
) =>
  db
    .query((k) =>
      k
        .with('acts', (q) =>
          q
            .selectFrom('BatchStateChange as n')
            .select(['n.recordedAt'])
            .select((eb) => eb.fn.min('n.id').as('first'))
            .where('n.tenantId', '=', tenantId)
            .where('n.batchId', '=', batchId)
            .where('n.kind', '=', 'stage')
            .$if(page.before !== undefined, (query) =>
              query.where('n.id', '<', sql<never>`${page.before}::bigint`),
            )
            .groupBy('n.recordedAt')
            .orderBy('n.recordedAt', 'desc')
            .limit(page.limit),
        )
        .selectFrom('acts')
        .innerJoin('BatchStateChange as note', (join) =>
          join.onRef('note.recordedAt', '=', 'acts.recordedAt'),
        )
        .leftJoinLateral(
          (eb) =>
            eb
              .selectFrom('BatchStateChange as earlier')
              .select('earlier.state')
              .whereRef('earlier.tenantId', '=', 'note.tenantId')
              .whereRef('earlier.batchId', '=', 'note.batchId')
              .where('earlier.kind', '=', 'stage')
              .whereRef('earlier.subjectId', '=', 'note.subjectId')
              .whereRef('earlier.recordedAt', '<', 'note.recordedAt')
              .orderBy('earlier.id', 'desc')
              .limit(1)
              .as('was'),
          (join) => join.onTrue(),
        )
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'note.tenantId').onRef('u.id', '=', 'note.actorId'),
        )
        // written in the same transaction, which is what ties the two
        .leftJoin('PhaseEvent as entry', (join) =>
          join
            .onRef('entry.tenantId', '=', 'note.tenantId')
            .onRef('entry.phaseId', '=', 'note.subjectId')
            .onRef('entry.createdAt', '=', 'note.beganAt')
            .on('entry.kind', '=', 'entered'),
        )
        .leftJoin('BatchPhase as p', (join) =>
          join.onRef('p.tenantId', '=', 'note.tenantId').onRef('p.id', '=', 'note.subjectId'),
        )
        .leftJoin('PhaseTemplate as t', (join) =>
          join.onRef('t.tenantId', '=', 'p.tenantId').onRef('t.id', '=', 'p.sourceTemplateId'),
        )
        .distinctOn(['note.recordedAt', 'note.subjectId'])
        .select((eb) => [
          eb.cast<string>('acts.first', 'text').as('act'),
          'u.displayName as actorName',
          'entry.reason',
          't.name as template',
          noted(sql`was.state`).as('before'),
          noted(sql`note.state`).as('after'),
          sql<boolean>`was.state -> 'items' is distinct from note.state -> 'items'`.as(
            'itemsMoved',
          ),
          sql<boolean>`was.state -> 'people' is distinct from note.state -> 'people'`.as(
            'peopleMoved',
          ),
        ])
        .select([epoch('note.recorded_at').as('done')])
        .where('note.tenantId', '=', tenantId)
        .where('note.batchId', '=', batchId)
        .where('note.kind', '=', 'stage')
        .orderBy('note.recordedAt', 'desc')
        .orderBy('note.subjectId')
        // the last a stage became in the act is what the act made of it
        .orderBy('note.id', 'desc')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const acts = new Map<string, StageAct & { moves: StageMove[] }>()
        for (const row of rows) {
          const move: StageMove = {
            before: stageOf(row.before),
            after: stageOf(row.after),
            itemsMoved: row.itemsMoved,
            peopleMoved: row.peopleMoved,
          }
          const act = acts.get(row.act)
          if (act === undefined) {
            acts.set(row.act, {
              id: row.act,
              at: msOf(row.done),
              actorName: row.actorName,
              reason: row.reason,
              template: move.before === null ? row.template : null,
              moves: [move],
            })
          } else act.moves.push(move)
        }
        return [...acts.values()]
      }),
    )
