import { insertParticipantEvents } from './db.ts'

/**
 * The record of an admission, one line per person admitted.
 *
 * Written wherever people join a roster, and told apart by whether the row
 * was created or brought back: "joined the round" and "was let back in"
 * are different facts, and the participant row cannot hold both.
 */
export const recordAdmissions = (
  tenantId: string,
  batchId: string,
  admitted: readonly { id: string; inserted: boolean }[],
  actorId: string | null,
  reason: string | null = null,
) =>
  insertParticipantEvents({
    tenantId,
    batchId,
    events: admitted.map((row) => ({
      participantId: row.id,
      kind: row.inserted ? ('included' as const) : ('readmitted' as const),
    })),
    actorId,
    reason,
  })
