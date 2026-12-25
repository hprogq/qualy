// What a batch's administrators owe it: what it says, what it is read with
// (admin-alerts.ts), and whether it is read at all.
//
// One module for the screens that read it and for the server that reads it
// first on the overview's behalf (BatchOverviewPage.server.tsx): the inputs
// are part of each read's cache key, so the counts a server read are the
// ones the desk finds, and the desk does not ask for them again while they
// are fresh. Free of React, so a server render can name it.

/** how long a count stands before another look, on every screen of the batch */
export const ADMIN_ALERTS_FRESH_MS = 60_000

/**
 * Whether this batch owes its administrators anything the desk and the
 * rail would list, by the batch's own word on the reader and on itself.
 *
 * Only for whoever manages it: the reads are refused to anybody else, and
 * a desk that asked anyway would only collect refusals. And not once it is
 * archived: an archived batch takes no appointment, no roster change and no
 * change to its questions (§9, §32.90①), so nothing listed there could be
 * mended - the staff page counts no pending organization change there for
 * the same reason.
 */
export const owesAdministration = (batch: {
  readonly status: 'draft' | 'active' | 'archived'
  readonly capabilities: { readonly manage: boolean }
}): boolean => batch.capabilities.manage && batch.status !== 'archived'

/** the inputs of the three counts; the totals ride on the first page, so one row is all it takes */
export const adminAlertReads = (batchId: string) => {
  const params = { batchId }
  return {
    alerts: { params, query: {} },
    placements: { params, query: { limit: '1' } },
    access: { params, query: { limit: '1' } },
  }
}

/** review stopped at one unit for want of a reviewer */
export interface ReviewGap {
  readonly nodeId: string | null
  readonly nodeName: string | null
  /** the unit from the root down; what tells two units of one name apart */
  readonly unitPath?: readonly string[]
  readonly roleIds?: readonly string[]
  readonly roleNames: readonly string[]
  readonly reason: 'no-assignee' | 'no-independent-reviewer' | 'panel-seat-unfilled'
  readonly waiting: number
}

/** one question a route misses somebody on, named */
export interface AlertedQuestion {
  readonly id: string
  readonly title: string
}

export interface AdminAlerts {
  /** review stopped for want of a reviewer, unit by unit */
  readonly gaps: readonly ReviewGap[]
  readonly blocked: {
    readonly groupTotal: number
    readonly waiting: number
    readonly units: number
  }
  /**
   * People some question's route finds nowhere to be reviewed, told apart
   * by the route: an ordinary route that misses somebody stops them filing
   * into that question, an escalation route only stops them appealing what
   * it concluded. The same question can stand in both.
   */
  readonly unreachable: {
    readonly cannotSubmit: number
    readonly cannotAppeal: number
    /** the questions whose ordinary route misses somebody, in the order the server lists them */
    readonly submitItems: readonly AlertedQuestion[]
    /** the questions whose escalation route misses somebody */
    readonly appealItems: readonly AlertedQuestion[]
  }
  /** people the organization now places somewhere the roster does not */
  readonly placements: { readonly changed: number; readonly unavailable: number }
  /** changes to the organization's appointments this batch has yet to take */
  readonly accessPending: number
  /** withdrawals that already took effect; information, never a decision to approve */
  readonly accessLapsed: number
  /** some count has not arrived yet */
  readonly pending: boolean
  /** some count could not be read, and none of what follows is known for it */
  readonly failed: boolean
  readonly retry: () => void
  readonly retrying: boolean
}
